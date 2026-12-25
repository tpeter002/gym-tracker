"""Reads what a Garmin watch measured: sleep, overnight HRV, resting heart rate, stress and Body Battery.

Part of the analyzer service (analyzer.py mounts `router`). The app posts a
span of days to /garmin/readings and gets back one record for each day the
watch has something for. What the numbers mean is worked out in the app; this
only fetches them and puts them into one plain shape.

It uses Garmin's own Personal API, which is separate from the sign-in that
connectors.py uses for sending workouts. A key made by hand in Garmin Connect
(connect.garmin.com/app/settings/personalApiToken) is exchanged for a token
that lasts a day, and with it the API only reads. Garmin does not answer web
pages on other sites, so the app cannot ask it directly — which is why this is
here.

The key comes with each request, or from GARMIN_PERSONAL_API_KEY in
server/.env. It is never written anywhere; the token it is exchanged for is
kept in memory only, and nothing that was read is kept at all.

Garmin limits how often it may be asked and does not say how often that is
("Rate limits may be adjusted periodically", its FAQ says), so this keeps well
clear: few requests, a pause between them, a ceiling of its own for any 24
hours, and silence for as long as Garmin asks once it does say no. When the
requests were made is kept in a file, so a restart doesn't start the count over.

Addresses, the longest span of each and the names of the values are from the
specification on Garmin's documentation page
(developer.garmin.com/gc-developer-program/personal/swagger-docs).
`uv run server/analyzer.py --garmin-shapes` prints the structure of what an
account really returns — names and types, never a value — to check against it.
"""

from __future__ import annotations

import base64
import datetime
import email.utils
import hashlib
import json
import math
import os
import re
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any, NamedTuple

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import jsonstore

API = "https://personal.connectapi.garmin.com"
TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token"
KEY_ENV = "GARMIN_PERSONAL_API_KEY"
KEY_PAGE = "connect.garmin.com/app/settings/personalApiToken"

MAX_DAYS = 186  # the longest span the app may ask for: nine requests, with the token
A_DAY = datetime.timedelta(days=1)
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}")

# How often Garmin is asked, counted over every key this analyzer is given. The one figure anybody has
# reported is a refusal after some 47 requests in a day; others got through hundreds. An ordinary day here
# takes four to ten, a first fetch of four months seven.
MOST_REQUESTS = 30
WINDOW = 24 * 3600
PACE = 1.0  # seconds between two requests
# After a 429: at least this long, longer if Garmin says so, and this much when it doesn't say.
SHORTEST_SILENCE = 3600
SILENCE = 6 * 3600
# When Garmin was asked in the last day, and until when it wants to be left alone. No key, no reading.
STORE = Path(__file__).with_name("garmin-requests.json")

router = APIRouter()
# The token each key was last exchanged for, under the key's fingerprint: {fingerprint: (token, good until)}.
_tokens: dict[str, tuple[str, float]] = {}
_tokens_lock = threading.Lock()
_turn = threading.Lock()  # held while waiting for the pace, so that two devices asking at once take turns


class ReadingsRequest(BaseModel):
    start: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    end: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    api_key: str | None = Field(default=None, max_length=4000, repr=False)


class GarminRefusal(Exception):
    """Garmin, or the way to it, said no. `status` is what the app is told."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def http_client() -> httpx.Client:
    return httpx.Client(timeout=60)


def base_url() -> str:
    return (os.environ.get("GARMIN_PERSONAL_API_BASE_URL", "").strip() or API).rstrip("/")


# --- how often Garmin is asked -------------------------------------------------

def asked_lately(store: dict, now: float) -> list[float]:
    """The moments Garmin was asked in the last 24 hours, oldest first."""
    asked = store.get("asked")
    return sorted(at for at in asked if isinstance(at, (int, float)) and at > now - WINDOW) if isinstance(asked, list) else []


def spoken(seconds: float) -> str:
    """A wait in words: "about 40 minutes", "about 3 hours"."""
    minutes = max(1, math.ceil(seconds / 60))
    if minutes < 90:
        return f"about {minutes} minute{'' if minutes == 1 else 's'}"
    return f"about {math.ceil(minutes / 60)} hours"


def make_sure_of_room(needed: int) -> None:
    """Refuses, without asking Garmin anything, when `needed` more requests would be too many or it wants to be left alone."""
    now = time.time()
    store = jsonstore.read(STORE)
    until = store.get("silent_until")
    if isinstance(until, (int, float)) and until > now:
        raise GarminRefusal(429, f"Garmin is limiting requests, so it is left alone for now. Try again in {spoken(until - now)}.")
    asked = asked_lately(store, now)
    over = len(asked) + needed - MOST_REQUESTS
    if over > 0:
        free = asked[min(over, len(asked)) - 1] + WINDOW if asked else now + WINDOW
        raise GarminRefusal(429, f"Garmin was asked {len(asked)} times in the last 24 hours, and the analyzer stops at {MOST_REQUESTS} "
                                 f"to stay clear of Garmin's limits. Try again in {spoken(free - now)}.")


def count_request() -> None:
    """Waits for the pace, then writes a request down — before it is made, so that none goes uncounted."""
    with _turn:
        asked = asked_lately(jsonstore.read(STORE), time.time())
        if asked:
            time.sleep(min(PACE, max(0.0, asked[-1] + PACE - time.time())))
        with jsonstore.lock:
            make_sure_of_room(1)
            now = time.time()
            store = jsonstore.read(STORE)
            try:
                jsonstore.write(STORE, {**store, "asked": [*asked_lately(store, now), now]})
            except OSError as error:
                raise GarminRefusal(500, f"The analyzer couldn't write down how often it asks Garmin ({type(error).__name__}), so it didn't ask.") from error


def retry_after(answer: httpx.Response) -> float | None:
    """How long Garmin wants to be left alone, in seconds, if it says: a number, or a date."""
    said = answer.headers.get("retry-after", "").strip()
    if said.isdigit():
        return float(said)
    try:
        return email.utils.parsedate_to_datetime(said).timestamp() - time.time()
    except (TypeError, ValueError):
        return None


def fall_silent(answer: httpx.Response) -> GarminRefusal:
    """Garmin said "too many": nothing more is asked until the time it gives has passed."""
    said = retry_after(answer)
    wait = SILENCE if said is None else max(SHORTEST_SILENCE, said)
    with jsonstore.lock:
        try:
            jsonstore.write(STORE, {**jsonstore.read(STORE), "silent_until": time.time() + wait})
        except OSError:
            pass  # then nothing can be counted either, and count_request refuses
    return GarminRefusal(429, f"Garmin is limiting requests, so it is left alone for now. Try again in {spoken(wait)}.")


def ask_garmin(client: httpx.Client, method: str, path: str, params: dict[str, str] | None, headers: dict[str, str]) -> httpx.Response:
    """Every request to Garmin goes through here."""
    count_request()
    try:
        answer = client.request(method, base_url() + path, params=params, headers=headers)
    except httpx.HTTPError as error:
        raise GarminRefusal(502, f"Garmin couldn't be reached ({type(error).__name__}).") from error
    if answer.status_code == 429:
        raise fall_silent(answer)
    return answer


# --- the key and its token ----------------------------------------------------

def fingerprint(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def token_expiry(token: str) -> float:
    """When a token stops working, read from the token itself; an hour from now if it doesn't say."""
    try:
        payload = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return float(claims["exp"])
    except (IndexError, KeyError, TypeError, ValueError):
        return time.time() + 3600


def scrubbed(text: str, key: str) -> str:
    """A piece of an answer that is safe to show: short, and never with the key in it."""
    return text.replace(key, "…")[:150] if key else text[:150]


def held_token(key: str) -> str | None:
    """The token in memory for a key, while it has ten minutes left."""
    with _tokens_lock:
        token, good_until = _tokens.get(fingerprint(key), ("", 0.0))
    return token if good_until - time.time() > 600 else None


def obtain_token(client: httpx.Client, key: str) -> str:
    """Exchanges the key for a new token, good for a day."""
    answer = ask_garmin(client, "POST", TOKEN_PATH, None, {"Accept": "*/*", "Authorization": f"ApiKey {key}"})
    if answer.status_code in (400, 401, 403):
        raise GarminRefusal(401, f"Garmin didn't accept the key. It may have expired: make a new one at {KEY_PAGE}.")
    token = answer.text.strip().strip('"')
    if answer.status_code != 200 or not token:
        raise GarminRefusal(502, f"Garmin answered the key with {answer.status_code} ({scrubbed(answer.text, key)}).")
    with _tokens_lock:
        _tokens[fingerprint(key)] = (token, token_expiry(token))
    return token


class Session:
    """Asks Garmin with one key, getting a new token once if the one it has is turned away."""

    def __init__(self, client: httpx.Client, key: str) -> None:
        self.client = client
        self.key = key
        self.token = held_token(key) or obtain_token(client, key)

    def get(self, path: str, params: dict[str, str] | None = None) -> Any:
        for attempt in (1, 2):
            answer = ask_garmin(self.client, "GET", path, params,
                                {"Accept": "application/json", "Authorization": f"Bearer {self.token}"})
            if answer.status_code != 401 or attempt == 2:
                break
            self.token = obtain_token(self.client, self.key)
        if answer.status_code in (401, 403):
            raise GarminRefusal(401, f"Garmin turned the request away ({answer.status_code}). The key may have expired: make a new one at {KEY_PAGE}.")
        if answer.status_code in (204, 404):
            return None  # nothing for those days
        if answer.status_code != 200:
            raise GarminRefusal(502, f"Garmin answered {answer.status_code} ({scrubbed(answer.text, self.key)}).")
        try:
            return answer.json() if answer.content else None
        except ValueError as error:
            raise GarminRefusal(502, "Garmin's answer couldn't be read.") from error


# --- finding the values in an answer -------------------------------------------

def at(item: Any, *path: str) -> Any:
    for name in path:
        item = item.get(name) if isinstance(item, dict) else None
    return item


def number(value: Any, low: float, high: float) -> float | None:
    """A measurement, if it is one and could be true."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if low <= value <= high else None


def read_hrv(item: dict) -> dict:
    status = item.get("status")
    known = isinstance(status, str) and status.strip().upper() not in ("", "NONE", "INVALID")
    return {"hrv": number(item.get("lastNightAvg"), 5, 300), "hrv_status": status.strip().lower()[:40] if known else None}


def read_sleep(item: dict) -> dict:
    return {
        # Garmin counts naps apart; a "night" of under an hour is one it failed to record.
        "sleep_seconds": number(item.get("sleepTimeSeconds"), 3600, 86_400),
        "sleep_score": number(at(item, "sleepScores", "overall", "value"), 0, 100),
    }


def read_summary(item: dict) -> dict:
    return {
        # On a day without a resting value Garmin puts the day's lowest here, and doesn't say which it is.
        "resting_hr": number(at(item, "heartRate", "restingValue"), 25, 150),
        "stress": number(at(item, "stress", "avgLevel"), 1, 100),
        "battery_high": number(at(item, "bodyBattery", "maxValue"), 0, 100),
        "battery_low": number(at(item, "bodyBattery", "minValue"), 0, 100),
    }


class Kind(NamedTuple):
    """One of the things Garmin is asked for."""

    name: str
    most_days: int  # in one request
    address: Callable[[str, str], tuple[str, dict[str, str] | None]]
    inside: str | None  # where in the answer the list of days is; None when the answer is the list
    read: Callable[[dict], dict]


# Three requests cover everything: the daily summary holds stress and Body Battery too, which have addresses
# of their own that needn't be asked. Garmin allows a month of sleep at a time and a year of summaries; it names
# no longest span for HRV (others have asked for a year).
KINDS = (
    Kind("hrv", MAX_DAYS, lambda start, end: (f"/hrv-service/hrv/daily/{start}/{end}", None), "hrvSummaries", read_hrv),
    Kind("sleep", 31, lambda start, end: ("/sleep-service/sleep/dailySleepSummariesByDate", {"startDate": start, "endDate": end}), None, read_sleep),
    Kind("summary", MAX_DAYS, lambda start, end: ("/usersummary-service/v2/dailysummaries", {"startDate": start, "endDate": end}), "data", read_summary),
)
FIELDS = ("hrv", "hrv_status", "sleep_seconds", "sleep_score", "resting_hr", "stress", "battery_high", "battery_low")


def day_records(kind: Kind, payload: Any) -> list[tuple[str, dict]]:
    """The answer's records, each with the day it is about."""
    if payload is None:
        return []
    items = payload if kind.inside is None else at(payload, kind.inside)
    if not isinstance(items, list):
        raise GarminRefusal(502, "Garmin's answer isn't in the form it documents.")
    return [(item["calendarDate"][:10], item) for item in items
            if isinstance(item, dict) and isinstance(item.get("calendarDate"), str) and DATE.match(item["calendarDate"])]


def spans(kind: Kind, start: datetime.date, end: datetime.date) -> Iterator[tuple[str, str]]:
    while start <= end:
        last = min(end, start + (kind.most_days - 1) * A_DAY)
        yield start.isoformat(), last.isoformat()
        start = last + A_DAY


def requests_for(key: str, start: datetime.date, end: datetime.date) -> int:
    """How many requests reading these days takes."""
    return sum(1 for kind in KINDS for _ in spans(kind, start, end)) + (0 if held_token(key) else 1)


def read_days(session: Session, start: datetime.date, end: datetime.date) -> tuple[list[dict], list[str]]:
    """One record per day that has anything, oldest first, and what couldn't be read."""
    days: dict[str, dict] = {}
    problems: list[str] = []
    refusal: GarminRefusal | None = None
    for kind in KINDS:
        found: dict[str, dict] = {}
        hopeless = False
        try:
            for span in spans(kind, start, end):
                for day, item in day_records(kind, session.get(*kind.address(*span))):
                    values = kind.read(item)
                    held = found.get(day)
                    # A day can have more than one sleep, a nap being one: the longest is the night.
                    if held is None or (values.get("sleep_seconds") or 0) > (held.get("sleep_seconds") or 0):
                        found[day] = values
        except GarminRefusal as error:
            refusal = refusal or error
            problems.append(f"{kind.name}: {error.message}")
            hopeless = error.status in (401, 429)  # the rest would be turned away the same way
        for day, values in found.items():
            if start.isoformat() <= day <= end.isoformat():
                days.setdefault(day, {}).update(values)
        if hopeless:
            break
    read = [{"date": day, **{name: values.get(name) for name in FIELDS}} for day, values in sorted(days.items())
            if any(value is not None for value in values.values())]
    if not read and refusal:
        raise refusal
    return read, problems


def own_key(request_key: str | None) -> str:
    return (request_key or "").strip() or os.environ.get(KEY_ENV, "").strip()


@router.post("/garmin/readings")
def garmin_readings(request: ReadingsRequest) -> dict:
    key = own_key(request.api_key)
    if not key:
        raise HTTPException(409, f"There is no Garmin key yet. Make one at {KEY_PAGE} and enter it in the app under Settings.")
    try:
        start, end = datetime.date.fromisoformat(request.start), datetime.date.fromisoformat(request.end)
    except ValueError as error:
        raise HTTPException(422, "Those aren't dates.") from error
    if end < start or (end - start).days >= MAX_DAYS:
        raise HTTPException(422, f"Ask for between one day and {MAX_DAYS} days.")
    try:
        make_sure_of_room(requests_for(key, start, end))  # all of it or none: half a fetch is a request wasted
        with http_client() as client:
            days, problems = read_days(Session(client, key), start, end)
    except GarminRefusal as error:
        raise HTTPException(error.status, error.message) from error
    used = len(asked_lately(jsonstore.read(STORE), time.time()))
    return {"days": days, "problems": problems, "requests": {"used": used, "limit": MOST_REQUESTS}}


# --- looking at what an account really returns ----------------------------------

def shape(value: Any, depth: int = 0) -> Any:
    """The structure of an answer with every value replaced by its type, so it can be shown to anyone."""
    if isinstance(value, dict):
        return {name: shape(item, depth + 1) for name, item in value.items()} if depth < 6 else "{…}"
    if isinstance(value, list):
        return [f"{len(value)} ×", shape(value[0], depth + 1)] if value else []
    return type(value).__name__


def print_shapes(days: int = 7) -> None:
    """Prints the structure of each answer for the last few days: names and types, never a value."""
    key = own_key(None)
    if not key:
        raise SystemExit(f"Put the key into server/.env as {KEY_ENV}=… first (make one at {KEY_PAGE}).")
    end = datetime.date.today()
    start = end - (days - 1) * A_DAY
    with http_client() as client:
        try:
            make_sure_of_room(requests_for(key, start, end))
            session = Session(client, key)
        except GarminRefusal as error:
            raise SystemExit(error.message) from error
        for kind in KINDS:
            path, params = kind.address(start.isoformat(), end.isoformat())
            print(f"\n== {kind.name}: GET {path}")
            try:
                payload = session.get(path, params)
                print(json.dumps(shape(payload), indent=2))
                records = day_records(kind, payload)
            except GarminRefusal as error:
                print(f"   refused: {error.message}")
                if error.status in (401, 429):
                    break
                continue
            understood = sorted({name for _, item in records for name, value in kind.read(item).items() if value is not None})
            print(f"   days found: {len(records)}; values understood: {', '.join(understood) or 'none'}")
