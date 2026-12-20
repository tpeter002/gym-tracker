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

Garmin publishes the addresses (github.com/garmin/connect-personal-api-python)
but not what the answers look like, so each value is looked for under the
names Garmin Connect is known to use, wherever in an answer they are.
`uv run server/analyzer.py --garmin-shapes` prints the structure of what an
account really returns — names and types, never a value — to check that against.
"""

from __future__ import annotations

import base64
import datetime
import hashlib
import json
import os
import re
import threading
import time
from collections.abc import Callable, Iterator
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

API = "https://personal.connectapi.garmin.com"
TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token"
KEY_ENV = "GARMIN_PERSONAL_API_KEY"
KEY_PAGE = "connect.garmin.com/app/settings/personalApiToken"

MAX_DAYS = 400  # the longest span one request may ask for
CHUNK_DAYS = 28  # Garmin Connect's daily statistics come at most four weeks at a time
A_DAY = datetime.timedelta(days=1)
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}")

router = APIRouter()
# The token each key was last exchanged for, under the key's fingerprint: {fingerprint: (token, good until)}.
_tokens: dict[str, tuple[str, float]] = {}
_tokens_lock = threading.Lock()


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
    return httpx.Client(timeout=30)


def base_url() -> str:
    return (os.environ.get("GARMIN_PERSONAL_API_BASE_URL", "").strip() or API).rstrip("/")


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


def obtain_token(client: httpx.Client, key: str, fresh: bool = False) -> str:
    """The token for a key: the one in memory while it has ten minutes left, otherwise a new one."""
    mark = fingerprint(key)
    with _tokens_lock:
        known = _tokens.get(mark)
        if known and not fresh and known[1] - time.time() > 600:
            return known[0]
    try:
        answer = client.post(base_url() + TOKEN_PATH, headers={"Accept": "*/*", "Authorization": f"ApiKey {key}"})
    except httpx.HTTPError as error:
        raise GarminRefusal(502, f"Garmin couldn't be reached ({type(error).__name__}).") from error
    if answer.status_code in (400, 401, 403):
        raise GarminRefusal(401, f"Garmin didn't accept the key. It may have expired: make a new one at {KEY_PAGE}.")
    if answer.status_code == 429:
        raise GarminRefusal(429, "Garmin is limiting requests right now; try again in an hour.")
    token = answer.text.strip().strip('"')
    if answer.status_code != 200 or not token:
        raise GarminRefusal(502, f"Garmin answered the key with {answer.status_code} ({scrubbed(answer.text, key)}).")
    with _tokens_lock:
        _tokens[mark] = (token, token_expiry(token))
    return token


class Session:
    """Asks Garmin with one key, getting a new token once if the one it has is turned away."""

    def __init__(self, client: httpx.Client, key: str) -> None:
        self.client = client
        self.key = key
        self.token = obtain_token(client, key)

    def get(self, path: str, params: dict[str, str] | None = None) -> Any:
        for attempt in (1, 2):
            try:
                answer = self.client.get(base_url() + path, params=params,
                                         headers={"Accept": "application/json", "Authorization": f"Bearer {self.token}"})
            except httpx.HTTPError as error:
                raise GarminRefusal(502, f"Garmin couldn't be reached ({type(error).__name__}).") from error
            if answer.status_code == 401 and attempt == 1:
                self.token = obtain_token(self.client, self.key, fresh=True)
                continue
            break
        if answer.status_code == 429:
            raise GarminRefusal(429, "Garmin is limiting requests right now; try again in an hour.")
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

def day_of(item: dict) -> str | None:
    """The calendar day a record is about."""
    for name in ("calendarDate", "date", "summaryDate", "calendarDay"):
        value = item.get(name)
        if isinstance(value, str) and DATE.match(value):
            return value[:10]
    return None


def day_records(payload: Any, depth: int = 0) -> Iterator[tuple[str, dict]]:
    """Every record in an answer that says which day it is about, however the answer wraps them."""
    if depth > 4:
        return
    if isinstance(payload, list):
        for item in payload:
            yield from day_records(item, depth + 1)
    elif isinstance(payload, dict):
        day = day_of(payload)
        if day:
            yield day, payload
            return
        for value in payload.values():
            if isinstance(value, (dict, list)):
                yield from day_records(value, depth + 1)


def find(item: Any, name: str, depth: int = 0) -> Any:
    """The value under `name`, in the record itself or in a record inside it (not inside lists: those are samples)."""
    if not isinstance(item, dict) or depth > 3:
        return None
    if name in item and not isinstance(item[name], (dict, list)):
        return item[name]
    for value in item.values():
        if isinstance(value, dict):
            found = find(value, name, depth + 1)
            if found is not None:
                return found
    return None


def at(item: Any, *path: str) -> Any:
    for name in path:
        item = item.get(name) if isinstance(item, dict) else None
    return item


def number(value: Any, low: float, high: float) -> float | None:
    """A measurement, if it is one and could be true."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if low <= value <= high else None


def first(item: dict, names: tuple[str, ...], low: float, high: float) -> float | None:
    for name in names:
        value = number(find(item, name), low, high)
        if value is not None:
            return value
    return None


def read_hrv(item: dict) -> dict:
    status = find(item, "status")
    return {
        "hrv": first(item, ("lastNightAvg", "lastNightAverage", "avgOvernightHrv"), 5, 300),
        "hrv_status": status.strip().lower()[:40] if isinstance(status, str) and status.strip() else None,
    }


def read_sleep(item: dict) -> dict:
    score = None
    for path in (("sleepScores", "overall", "value"), ("dailySleepDTO", "sleepScores", "overall", "value"),
                 ("overallSleepScore", "value"), ("sleepScore",), ("overallSleepScore",), ("overallScore",)):
        score = number(at(item, *path), 0, 100)
        if score is not None:
            break
    return {
        # Garmin counts naps apart; a "night" of under an hour is one it failed to record.
        "sleep_seconds": first(item, ("sleepTimeSeconds", "totalSleepSeconds", "sleepTimeInSeconds", "durationInSeconds"), 3600, 86_400),
        "sleep_score": score,
    }


def read_summary(item: dict) -> dict:
    return {
        "resting_hr": first(item, ("restingHeartRate", "restingHeartRateInBeatsPerMinute", "restingHR"), 25, 150),
        "stress": first(item, ("averageStressLevel", "overallStressLevel", "avgStressLevel"), 1, 100),
        "battery_high": first(item, ("bodyBatteryHighestValue", "highestBodyBattery", "bodyBatteryHigh"), 0, 100),
        "battery_low": first(item, ("bodyBatteryLowestValue", "lowestBodyBattery", "bodyBatteryLow"), 0, 100),
    }


def read_stress(item: dict) -> dict:
    return {"stress": first(item, ("overallStressLevel", "averageStressLevel", "avgStressLevel"), 1, 100)}


def read_battery(item: dict) -> dict:
    found = read_summary(item)
    levels: list[float] = []
    samples = item.get("bodyBatteryValuesArray")
    if isinstance(samples, list):
        # Each sample is a row with its time first; the level is the first number after it.
        for sample in samples:
            if isinstance(sample, list):
                level = next((value for value in sample[1:] if isinstance(value, (int, float)) and not isinstance(value, bool)), None)
                if number(level, 0, 100) is not None:
                    levels.append(level)
    return {
        "battery_high": found["battery_high"] if found["battery_high"] is not None else (max(levels) if levels else None),
        "battery_low": found["battery_low"] if found["battery_low"] is not None else (min(levels) if levels else None),
    }


def iso(day: datetime.date) -> str:
    return day.isoformat()


# What is asked, in this order; where two answers both hold a value, the first one read is kept.
KINDS: tuple[tuple[str, Callable[[str, str], tuple[str, dict[str, str] | None]], Callable[[dict], dict]], ...] = (
    ("hrv", lambda start, end: (f"/hrv-service/hrv/daily/{start}/{end}", None), read_hrv),
    ("sleep", lambda start, end: ("/sleep-service/sleep/dailySleepSummariesByDate", {"startDate": start, "endDate": end}), read_sleep),
    ("summary", lambda start, end: ("/usersummary-service/v2/dailysummaries", {"startDate": start, "endDate": end}), read_summary),
    ("stress", lambda start, end: (f"/usersummary-service/stats/stress/daily/{start}/{end}", None), read_stress),
    ("battery", lambda start, end: ("/wellness-service/wellness/bodyBattery/reports/daily", {"startDate": start, "endDate": end}), read_battery),
)
FIELDS = ("hrv", "hrv_status", "sleep_seconds", "sleep_score", "resting_hr", "stress", "battery_high", "battery_low")


def chunks(start: datetime.date, end: datetime.date) -> Iterator[tuple[datetime.date, datetime.date]]:
    while start <= end:
        last = min(end, start + (CHUNK_DAYS - 1) * A_DAY)
        yield start, last
        start = last + A_DAY


def read_days(session: Session, start: datetime.date, end: datetime.date) -> tuple[list[dict], list[str]]:
    """One record per day that has anything, oldest first, and what couldn't be read."""
    days: dict[str, dict] = {}
    problems: list[str] = []
    refusal: GarminRefusal | None = None
    for kind, address, read in KINDS:
        try:
            for chunk_start, chunk_end in chunks(start, end):
                path, params = address(iso(chunk_start), iso(chunk_end))
                for day, item in day_records(session.get(path, params)):
                    if not iso(start) <= day <= iso(end):
                        continue
                    record = days.setdefault(day, {})
                    for name, value in read(item).items():
                        if value is not None and record.get(name) is None:
                            record[name] = value
        except GarminRefusal as error:
            refusal = refusal or error
            problems.append(f"{kind}: {error.message}")
            if error.status in (401, 429):
                break  # the rest would be turned away the same way
    if not days and refusal:
        raise refusal
    found = [{"date": day, **{name: record.get(name) for name in FIELDS}} for day, record in sorted(days.items()) if record]
    return found, problems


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
        with http_client() as client:
            days, problems = read_days(Session(client, key), start, end)
    except GarminRefusal as error:
        raise HTTPException(error.status, error.message) from error
    return {"days": days, "problems": problems}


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
            session = Session(client, key)
        except GarminRefusal as error:
            raise SystemExit(error.message) from error
        for kind, address, read in KINDS:
            path, params = address(iso(start), iso(end))
            print(f"\n== {kind}: GET {path}")
            try:
                payload = session.get(path, params)
            except GarminRefusal as error:
                print(f"   refused: {error.message}")
                continue
            print(json.dumps(shape(payload), indent=2))
            records = list(day_records(payload))
            understood = sorted({name for _, item in records for name, value in read(item).items() if value is not None})
            print(f"   days found: {len(records)}; values understood: {', '.join(understood) or 'none'}")
