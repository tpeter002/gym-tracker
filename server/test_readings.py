# /// script
# requires-python = ">=3.11"
# dependencies = ["fastapi", "httpx", "pytest"]
# ///
"""Tests for readings.py: fetching what a Garmin watch measured.

    uv run server/test_readings.py

Nothing here talks to Garmin: its Personal API is an in-process stand-in that
records what it is asked. The answers it gives are made up, in the form of the
specification on Garmin's documentation page.
"""

from __future__ import annotations

import base64
import datetime
import email.utils
import json
import sys
import time

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import readings

KEY = "key-made-up-0123456789"


def token(expires_in: float = 86_400, name: str = "one") -> str:
    """A token the way Garmin makes them: three parts, the middle one saying when it ends."""
    claims = base64.urlsafe_b64encode(json.dumps({"exp": time.time() + expires_in, "n": name}).encode()).decode().rstrip("=")
    return f"header.{claims}.signature"


def days_between(start: str, end: str) -> list[str]:
    first, last = datetime.date.fromisoformat(start), datetime.date.fromisoformat(end)
    return [(first + datetime.timedelta(days=offset)).isoformat() for offset in range((last - first).days + 1)]


def eve(day: str) -> str:
    return (datetime.date.fromisoformat(day) - datetime.timedelta(days=1)).isoformat()


def activity(identity: int, day: str, kind: str = "treadmill_running", **more) -> dict:
    """One activity the way Garmin lists it, with some of what the app must never see."""
    began = datetime.datetime.fromisoformat(f"{day}T17:30:00+00:00")
    return {"activityId": identity, "activityName": "Sampleville Running", "startTimeLocal": f"{day} 18:30:00", "startTimeGMT": f"{day} 17:30:00",
            "beginTimestamp": int(began.timestamp() * 1000), "activityType": {"typeId": 18, "typeKey": kind, "parentTypeId": 1}, "isParent": False,
            "startLatitude": 12.3, "startLongitude": 45.6, "duration": 1800.4, "distance": 5000.0, "averageHR": 142.0, "maxHR": 160.0,
            "moderateIntensityMinutes": 4, "vigorousIntensityMinutes": 25, "ownerFullName": "Sam Sample", **more}


class Garmin:
    """Stands in for personal.connectapi.garmin.com: one made-up day after another, and every request kept."""

    def __init__(self, monkeypatch) -> None:
        self.requests: list[httpx.Request] = []
        self.tokens = [token(name="one"), token(name="two")]
        self.issued = 0
        self.key_status = 200
        self.refuse: dict[str, int] = {}  # a piece of a path → the status every request to it gets
        self.refusal_headers: dict[str, str] = {}
        self.reject_token: str | None = None  # a token that is turned away, as one revoked early would be
        self.empty: set[str] = set()  # days the watch wasn't worn
        self.activities: list[dict] = []  # newest first, as Garmin lists them
        self.failure: Exception | None = None
        monkeypatch.setattr(readings, "http_client", lambda: httpx.Client(transport=httpx.MockTransport(self.handle)))

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.failure:
            raise self.failure
        path = request.url.path
        if path == readings.TOKEN_PATH:
            if request.headers["authorization"] != f"ApiKey {KEY}" or self.key_status != 200:
                return httpx.Response(self.key_status if self.key_status != 200 else 401, text="Unauthorized")
            issued = self.tokens[min(self.issued, len(self.tokens) - 1)]
            self.issued += 1
            return httpx.Response(200, text=issued)
        if request.headers["authorization"] == f"Bearer {self.reject_token}":
            return httpx.Response(401, json={"message": "expired"})
        assert request.headers["authorization"].startswith("Bearer header.")
        for piece, status in self.refuse.items():
            if piece in path:
                return httpx.Response(status, text=f"no, and here is the key back: {KEY}", headers=self.refusal_headers)
        if path.startswith("/hrv-service/hrv/daily/"):
            start, end = path.split("/")[-2:]
            return httpx.Response(200, json={"userProfilePk": 1, "hrvSummaries": [
                {"calendarDate": day, "weeklyAvg": 60, "lastNightAvg": 55 + index, "lastNight5MinHigh": 90,
                 "baseline": {"lowUpper": 48, "balancedLow": 52, "balancedUpper": 70, "markerValue": 0.4},
                 "status": "BALANCED", "feedbackPhrase": "HRV_BALANCED_2", "createTimeStamp": f"{day}T06:10:00.0"}
                for index, day in enumerate(days_between(start, end)) if day not in self.empty]})
        params = dict(request.url.params)
        if path == "/sleep-service/sleep/dailySleepSummariesByDate":
            return httpx.Response(200, json=[
                {"id": index, "calendarDate": day, "sleepTimeSeconds": 25_200 + 600 * index, "napTimeSeconds": 0,
                 "sleepStartTimestampLocal": f"{eve(day)}T23:10:00.0", "sleepEndTimestampLocal": f"{day}T07:{index % 60:02}:00.0", "deepSleepSeconds": 5000,
                 "sleepScores": {"overall": {"value": 70 + index, "qualifierKey": "FAIR"}, "remPercentage": {"value": 21}}}
                for index, day in enumerate(days_between(params["startDate"], params["endDate"])) if day not in self.empty])
        if path == "/usersummary-service/v2/dailysummaries":
            return httpx.Response(200, json={"data": [
                {"calendarDate": day, "source": "garmin", "movement": {"steps": {"goal": 9000, "value": 8000}},
                 "heartRate": {"minValue": 44, "maxValue": 150, "restingValue": 50 + index},
                 "stress": {"avgLevel": 30, "maxLevel": 90, "qualifier": "balanced"},
                 "bodyBattery": {"minValue": 20, "maxValue": 88, "latestValue": 41}}
                for index, day in enumerate(days_between(params["startDate"], params["endDate"])) if day not in self.empty]})
        if path == readings.ACTIVITIES:
            start, limit = int(params["start"]), int(params["limit"])
            within = [item for item in self.activities if params["startDate"] <= item["startTimeLocal"][:10] <= params["endDate"]]
            return httpx.Response(200, json=within[start:start + limit])
        return httpx.Response(404, text="Not Found")

    def paths(self) -> list[str]:
        return [request.url.path for request in self.requests]


@pytest.fixture(autouse=True)
def clean_slate(monkeypatch, tmp_path):
    """Each test starts with no token in memory, no key in the environment and nothing asked yet — and doesn't wait."""
    readings._tokens.clear()
    monkeypatch.setattr(readings, "STORE", tmp_path / "garmin-requests.json")
    monkeypatch.setattr(readings, "PACE", 0.0)
    monkeypatch.delenv(readings.KEY_ENV, raising=False)
    monkeypatch.delenv("GARMIN_PERSONAL_API_BASE_URL", raising=False)


@pytest.fixture
def garmin(monkeypatch) -> Garmin:
    return Garmin(monkeypatch)


@pytest.fixture
def api() -> TestClient:
    app = FastAPI()
    app.include_router(readings.router)
    return TestClient(app)


def ask(api: TestClient, start: str = "2026-12-01", end: str = "2026-12-03", **more) -> httpx.Response:
    return api.post("/garmin/readings", json={"start": start, "end": end, "api_key": KEY, **more})


# --- what comes back -----------------------------------------------------------

def test_a_day_is_one_record_with_what_each_answer_holds(garmin, api):
    answer = ask(api)
    assert answer.status_code == 200
    body = answer.json()
    assert body["problems"] == []
    assert body["requests"] == {"used": 5, "limit": 30}  # the key's exchange, one for each kind and one for the activities
    assert [day["date"] for day in body["days"]] == ["2026-12-01", "2026-12-02", "2026-12-03"]
    assert body["days"][1] == {
        "date": "2026-12-02",
        "hrv": 56, "hrv_status": "balanced",
        "sleep_seconds": 25_800, "sleep_score": 71,
        "sleep_start": -50, "sleep_end": 421,  # ten past eleven the evening before, a minute past seven
        "resting_hr": 51,
        "stress": 30,
        "battery_high": 88, "battery_low": 20,
        "steps": 8000,
    }


def test_the_key_is_exchanged_once_and_every_request_carries_the_token(garmin, api):
    ask(api)
    ask(api)
    assert garmin.paths().count(readings.TOKEN_PATH) == 1  # the second request reuses the token in memory
    assert garmin.requests[0].method == "POST"
    assert garmin.requests[0].headers["authorization"] == f"ApiKey {KEY}"
    for request in garmin.requests[1:]:
        assert request.method == "GET"  # it only ever reads
        assert request.headers["authorization"] == f"Bearer {garmin.tokens[0]}"
        assert KEY not in str(request.url)


def test_four_months_take_eight_requests(garmin, api):
    # What the app asks for the first time: 120 days. Only sleep has to be asked for a month at a time.
    answer = ask(api, "2026-08-23", "2026-12-20")
    assert len(answer.json()["days"]) == 120
    assert [path.split("/")[1] for path in garmin.paths()] == [
        "personalapitoken-service", "hrv-service", *["sleep-service"] * 4, "usersummary-service", "activitylist-service"]
    assert garmin.paths()[1] == "/hrv-service/hrv/daily/2026-08-23/2026-12-20"
    sleep = [dict(request.url.params) for request in garmin.requests if "sleep-service" in request.url.path]
    assert sleep == [{"startDate": "2026-08-23", "endDate": "2026-09-22"}, {"startDate": "2026-09-23", "endDate": "2026-10-23"},
                     {"startDate": "2026-10-24", "endDate": "2026-11-23"}, {"startDate": "2026-11-24", "endDate": "2026-12-20"}]


def test_days_the_watch_was_not_worn_are_left_out(garmin, api):
    garmin.empty = {"2026-12-02"}
    assert [day["date"] for day in ask(api).json()["days"]] == ["2026-12-01", "2026-12-03"]


def test_days_outside_what_was_asked_are_not_passed_on(garmin, api, monkeypatch):
    # Garmin answering with more than it was asked for must not put days into the app that it did not ask about.
    real = garmin.handle

    def generous(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/hrv-service/"):
            garmin.requests.append(request)
            return httpx.Response(200, json={"hrvSummaries": [{"calendarDate": "2026-11-30", "lastNightAvg": 60},
                                                              {"calendarDate": "2026-12-01", "lastNightAvg": 61}]})
        return real(request)

    monkeypatch.setattr(readings, "http_client", lambda: httpx.Client(transport=httpx.MockTransport(generous)))
    assert [day["date"] for day in ask(api, "2026-12-01", "2026-12-01").json()["days"]] == ["2026-12-01"]


def test_values_that_cannot_be_true_are_dropped():
    assert readings.read_hrv({"lastNightAvg": 0, "status": ""}) == {"hrv": None, "hrv_status": None}
    assert readings.read_hrv({"lastNightAvg": True, "status": "NONE"}) == {"hrv": None, "hrv_status": None}  # true is not a number
    assert readings.read_hrv({"lastNightAvg": 48, "status": "INVALID"}) == {"hrv": 48, "hrv_status": None}
    assert readings.read_sleep({"calendarDate": "2026-12-01", "sleepTimeSeconds": 600})["sleep_seconds"] is None  # ten minutes is not a night
    assert readings.read_sleep({"calendarDate": "2026-12-01", "sleepTimeSeconds": 90_000, "sleepScores": None}) == {
        "sleep_seconds": None, "sleep_score": None, "sleep_start": None, "sleep_end": None}
    assert readings.read_summary({"heartRate": {"restingValue": 400}, "stress": {"avgLevel": -1}, "bodyBattery": None}) == {
        "resting_hr": None, "stress": None, "battery_high": None, "battery_low": None, "steps": None}
    assert readings.read_summary({"movement": {"steps": {"goal": 9000, "value": 0}}})["steps"] is None  # the watch was not worn
    assert readings.read_summary({"movement": {"steps": 8000}})["steps"] is None


def test_a_nap_does_not_take_the_place_of_the_night(garmin, api, monkeypatch):
    real = garmin.handle
    sleeps = [{"calendarDate": "2026-12-01", "sleepTimeSeconds": 4000, "sleepScores": {"overall": {"value": 20}}},
              {"calendarDate": "2026-12-01", "sleepTimeSeconds": 27_000, "sleepScores": {"overall": {"value": 81}}},
              {"calendarDate": "2026-12-01", "sleepTimeSeconds": None}]
    monkeypatch.setattr(readings, "http_client", lambda: httpx.Client(transport=httpx.MockTransport(
        lambda request: httpx.Response(200, json=sleeps) if "sleep-service" in request.url.path else real(request))))
    day = ask(api, "2026-12-01", "2026-12-01").json()["days"][0]
    assert (day["sleep_seconds"], day["sleep_score"]) == (27_000, 81)


@pytest.mark.parametrize("start, end, expected", [
    ("2026-11-30T23:10:00.0", "2026-12-01T06:40:00.0", (-50, 400)),
    ("2026-12-01T00:20:00.000+01:00", "2026-12-01T07:30:00.000+01:00", (20, 450)),  # an offset: the clock on the wall still counts
    (1_796_080_200_000, 1_796_107_200_000, (-50, 400)),  # milliseconds that read as UTC give the local time
    ("1796080200000", "1796107200000", (-50, 400)),
    ("2026-12-01T01:00:00.0", "2026-12-01T03:00:00.0", (None, None)),  # two hours can't hold seven of sleep
    ("2026-11-27T23:00:00.0", "2026-12-01T06:40:00.0", (None, None)),
    (None, "2026-12-01T06:40:00.0", (None, None)),
    ("half past", True, (None, None)),
])
def test_when_a_night_began_and_ended_is_told_in_minutes_from_midnight(start, end, expected):
    read = readings.read_sleep({"calendarDate": "2026-12-01", "sleepTimeSeconds": 25_200, "sleepStartTimestampLocal": start, "sleepEndTimestampLocal": end})
    assert (read["sleep_start"], read["sleep_end"]) == expected
    assert read["sleep_seconds"] == 25_200  # a night without its hours is still a night


# --- runs, rides and swims -----------------------------------------------------

def test_an_activity_comes_as_when_what_how_long_and_how_hard(garmin, api):
    garmin.activities = [activity(12, "2026-12-03"), activity(11, "2026-12-01", "Lap Swimming", distance=None, averageHR=None, vigorousIntensityMinutes=None)]
    answer = ask(api)
    body = answer.json()
    assert [(item["id"], item["type"]) for item in body["activities"]] == [("11", "lap_swimming"), ("12", "treadmill_running")]  # oldest first
    assert body["activities"][1] == {
        "id": "12", "date": "2026-12-03", "started_at": int(datetime.datetime(2026, 12, 3, 17, 30, tzinfo=datetime.UTC).timestamp() * 1000),
        "type": "treadmill_running", "seconds": 1800, "meters": 5000.0, "average_hr": 142.0, "moderate_minutes": 4, "vigorous_minutes": 25,
    }
    assert (body["activities"][0]["meters"], body["activities"][0]["average_hr"], body["activities"][0]["vigorous_minutes"]) == (None, None, None)
    assert body["activities_since"] == "2026-12-01"
    for private in ("Sampleville", "Sam Sample", "12.3", "45.6"):  # where it was and whose it is stays at Garmin
        assert private not in answer.text


def test_the_legs_of_a_multisport_activity_count_and_the_whole_does_not(garmin, api):
    garmin.activities = [activity(3, "2026-12-02", "running", parentId=1), activity(2, "2026-12-02", "road_biking", parentId=1),
                         activity(1, "2026-12-02", "multi_sport", isParent=True)]
    assert {item["id"] for item in ask(api).json()["activities"]} == {"2", "3"}
    assert dict(garmin.requests[-1].url.params)["excludeChildren"] == "false"


@pytest.mark.parametrize("change", [
    {"activityId": None}, {"activityId": True}, {"activityType": None}, {"activityType": {"typeKey": 1}}, {"beginTimestamp": None}, {"beginTimestamp": 5},
    {"duration": None}, {"duration": 12}, {"startTimeLocal": None}, {"startTimeLocal": "soon"},
])
def test_what_is_no_activity_is_left_out(change):
    assert readings.read_activity({**activity(1, "2026-12-01"), **change}) is None
    assert readings.read_activity("text") is None


def test_more_activities_than_a_page_holds_are_asked_for_page_by_page(garmin, api):
    days = days_between("2026-08-23", "2026-12-20")[::-1]
    garmin.activities = [activity(1000 - index, days[index]) for index in range(95)]
    body = ask(api, "2026-08-23", "2026-12-20").json()
    assert len(body["activities"]) == 95 and body["activities_since"] == "2026-08-23"
    asked = [dict(request.url.params)["start"] for request in garmin.requests if request.url.path == readings.ACTIVITIES]
    assert asked == ["0", "40", "80"]
    assert len(garmin.requests) == 10


def test_when_there_are_too_many_it_says_from_when_on_they_are_all_there(garmin, api):
    days = days_between("2026-08-23", "2026-12-20")[::-1]
    garmin.activities = [activity(5000 - index, days[index // 2]) for index in range(230)]  # two a day
    body = ask(api, "2026-08-23", "2026-12-20").json()
    assert len(body["activities"]) == readings.MOST_PAGES * readings.ACTIVITY_PAGE == 200
    assert body["activities"][0]["date"] == days[99]
    assert body["activities_since"] == days[98]  # the oldest day may have been cut in two
    assert body["problems"] == []  # asking again would bring the same


def test_activities_failing_leaves_the_days(garmin, api):
    garmin.refuse = {"/activitylist-service/": 500}
    body = ask(api).json()
    assert len(body["days"]) == 3
    assert (body["activities"], body["activities_since"]) == ([], None)
    assert body["problems"][0].startswith("activities: Garmin answered 500")


def test_activities_are_not_asked_for_once_garmin_turns_a_request_away(garmin, api):
    garmin.refuse = {"/hrv-service/": 500, "/sleep-service/": 429}
    body = ask(api)
    assert body.status_code == 502  # nothing was read; the first refusal is what is told
    assert not any("activitylist" in path for path in garmin.paths())


def test_a_day_with_an_activity_and_no_reading_is_still_an_answer(garmin, api):
    garmin.refuse = {"/hrv-service/": 204, "/sleep-service/": 204, "usersummary": 500}
    garmin.activities = [activity(1, "2026-12-01")]
    body = ask(api).json()
    assert body["days"] == [] and len(body["activities"]) == 1


def test_an_answer_in_another_form_is_said_not_swallowed(garmin, api, monkeypatch):
    real = garmin.handle
    monkeypatch.setattr(readings, "http_client", lambda: httpx.Client(transport=httpx.MockTransport(
        lambda request: httpx.Response(200, json={"summaries": []}) if "hrv-service" in request.url.path else real(request))))
    body = ask(api).json()
    assert body["problems"] == ["hrv: Garmin's answer isn't in the form it documents."]
    assert [day["resting_hr"] for day in body["days"]] == [50, 51, 52]


# --- when Garmin says no -------------------------------------------------------

def test_without_a_key_it_says_where_to_make_one(garmin, api):
    answer = api.post("/garmin/readings", json={"start": "2026-12-01", "end": "2026-12-03"})
    assert answer.status_code == 409
    assert readings.KEY_PAGE in answer.json()["detail"]
    assert garmin.requests == []


def test_the_key_in_the_environment_is_used_when_the_app_sends_none(garmin, api, monkeypatch):
    monkeypatch.setenv(readings.KEY_ENV, KEY)
    answer = api.post("/garmin/readings", json={"start": "2026-12-01", "end": "2026-12-01"})
    assert answer.status_code == 200 and len(answer.json()["days"]) == 1


def test_a_key_garmin_refuses_is_a_401_that_never_repeats_the_key(garmin, api):
    garmin.key_status = 401
    answer = ask(api)
    assert answer.status_code == 401
    assert "make a new one" in answer.json()["detail"]
    assert KEY not in answer.text
    assert garmin.paths() == [readings.TOKEN_PATH]  # nothing else is tried with a key that doesn't work


def test_a_token_turned_away_early_is_replaced_once(garmin, api):
    garmin.reject_token = garmin.tokens[0]
    answer = ask(api)
    assert answer.status_code == 200 and len(answer.json()["days"]) == 3
    assert garmin.paths().count(readings.TOKEN_PATH) == 2
    assert garmin.requests[-1].headers["authorization"] == f"Bearer {garmin.tokens[1]}"


def test_a_token_about_to_run_out_is_not_used_again(garmin, api):
    garmin.tokens = [token(expires_in=300, name="short"), token(name="long")]
    ask(api)
    ask(api)
    assert garmin.paths().count(readings.TOKEN_PATH) == 2


def test_one_answer_failing_leaves_the_rest_and_says_so(garmin, api):
    garmin.refuse = {"/hrv-service/": 500}
    body = ask(api).json()
    assert [day["hrv"] for day in body["days"]] == [None, None, None]
    assert [day["resting_hr"] for day in body["days"]] == [50, 51, 52]
    assert len(body["problems"]) == 1 and body["problems"][0].startswith("hrv: Garmin answered 500")
    assert KEY not in json.dumps(body)  # Garmin's own words are passed on, the key in them is not


def test_garmin_out_of_reach_is_a_502(garmin, api):
    garmin.failure = httpx.ConnectError("no route")
    answer = ask(api)
    assert answer.status_code == 502 and "couldn't be reached" in answer.json()["detail"]


def test_an_answer_with_nothing_in_it_is_no_days_and_no_problem(garmin, api):
    garmin.refuse = {"/hrv-service/": 204, "/sleep-service/": 404, "usersummary": 204, "/activitylist-service/": 204}
    body = ask(api).json()
    assert (body["days"], body["problems"]) == ([], [])


@pytest.mark.parametrize("start, end", [
    ("2026-12-03", "2026-12-01"),  # backwards
    ("2025-01-01", "2026-12-01"),  # too long
    ("2026-02-30", "2026-03-01"),  # no such day
    ("yesterday", "today"),
])
def test_a_span_that_makes_no_sense_is_refused_before_garmin_is_asked(garmin, api, start, end):
    assert ask(api, start, end).status_code == 422
    assert garmin.requests == []


# --- staying clear of Garmin's limits ------------------------------------------

def store(asked_ago: list[float] = (), silent_for: float | None = None) -> None:
    """Puts requests made so many seconds ago into the count, and a silence that has so long to go."""
    now = time.time()
    data: dict = {"asked": [now - ago for ago in asked_ago]}
    if silent_for is not None:
        data["silent_until"] = now + silent_for
    readings.STORE.write_text(json.dumps(data))


def test_every_request_is_counted_and_the_file_holds_only_when(garmin, api):
    ask(api)
    ask(api)
    kept = json.loads(readings.STORE.read_text())
    assert len(kept["asked"]) == len(garmin.requests) == 9  # the token is exchanged once
    assert set(kept) == {"asked"} and all(isinstance(at, float) for at in kept["asked"])


def test_the_ceiling_is_never_passed_however_often_the_app_asks(garmin, api):
    answers = [ask(api) for _ in range(40)]
    assert len(garmin.requests) <= readings.MOST_REQUESTS == 30
    assert answers[0].status_code == 200
    assert answers[-1].status_code == 429
    assert "in the last 24 hours, and the analyzer stops at 30" in answers[-1].json()["detail"]
    assert "Try again in about 24 hours." in answers[-1].json()["detail"]


def test_a_restart_does_not_start_the_count_over(garmin, api):
    store(asked_ago=[60 * minute for minute in range(1, 31)])
    assert ask(api).status_code == 429
    assert garmin.requests == []


def test_a_fetch_that_would_not_fit_is_not_begun(garmin, api):
    store(asked_ago=[3600] * 21)  # nine left, and four months may take ten
    assert ask(api, "2026-08-23", "2026-12-20").status_code == 429
    assert garmin.requests == []
    assert ask(api).status_code == 200  # a few days take five


def test_requests_older_than_a_day_no_longer_count(garmin, api):
    store(asked_ago=[24 * 3600 + 60] * 30)
    assert ask(api).status_code == 200
    # And it says when there is room again: here when the five oldest have aged out, in two hours.
    readings._tokens.clear()
    store(asked_ago=[22 * 3600] * 5 + [60] * 25)
    assert "Try again in about 2 hours." in ask(api).json()["detail"]


def test_replacing_a_token_counts_against_the_ceiling_too(garmin, api):
    garmin.reject_token = garmin.tokens[0]
    store(asked_ago=[3600] * 26)  # four left, and with a token in memory that would be enough for the plan
    readings._tokens[readings.fingerprint(KEY)] = (garmin.tokens[0], time.time() + 80_000)
    garmin.issued = 1
    body = ask(api).json()
    assert len(garmin.requests) == 4  # HRV turned away, a new token, HRV, sleep
    assert [day["hrv"] for day in body["days"]] == [55, 56, 57]
    assert body["problems"] and body["problems"][0].startswith("summary: Garmin was asked 30 times")


def test_once_garmin_says_too_many_nothing_more_is_asked(garmin, api):
    garmin.refuse = {"/sleep-service/": 429}
    body = ask(api).json()
    assert [day["hrv"] for day in body["days"]] == [55, 56, 57]  # what was read before is kept
    assert body["problems"] == ["sleep: Garmin is limiting requests, so it is left alone for now. Try again in about 6 hours."]
    asked = len(garmin.requests)
    assert not any("usersummary" in path for path in garmin.paths())  # it stopped there

    garmin.refuse = {}
    answer = ask(api)  # asked for by hand, or after a restart: the same
    assert answer.status_code == 429 and "left alone" in answer.json()["detail"]
    assert len(garmin.requests) == asked


@pytest.mark.parametrize("said, wait", [
    ({}, 6 * 3600),
    ({"Retry-After": "7200"}, 7200),
    ({"Retry-After": "5"}, 3600),  # never less than an hour
    ({"Retry-After": "soon"}, 6 * 3600),
])
def test_the_silence_is_as_long_as_garmin_asks_for(garmin, api, said, wait):
    garmin.refuse = {"/hrv-service/": 429}
    garmin.refusal_headers = said
    assert ask(api).status_code == 429
    until = json.loads(readings.STORE.read_text())["silent_until"]
    assert until - time.time() == pytest.approx(wait, abs=5)


def test_retry_after_may_be_a_date():
    in_three_hours = email.utils.formatdate(time.time() + 3 * 3600, usegmt=True)
    assert readings.retry_after(httpx.Response(429, headers={"Retry-After": in_three_hours})) == pytest.approx(3 * 3600, abs=5)


def test_a_silence_that_is_over_is_over(garmin, api):
    store(silent_for=-1)
    assert ask(api).status_code == 200


def test_the_exchange_of_the_key_can_be_limited_too(garmin, api):
    garmin.key_status = 429
    assert ask(api).status_code == 429
    assert ask(api).status_code == 429
    assert garmin.paths() == [readings.TOKEN_PATH]


def test_without_being_able_to_count_it_does_not_ask(garmin, api, monkeypatch, tmp_path):
    monkeypatch.setattr(readings, "STORE", tmp_path / "gone" / "garmin-requests.json")
    answer = ask(api)
    assert answer.status_code == 500 and "didn't ask" in answer.json()["detail"]
    assert garmin.requests == []


def test_there_is_a_pause_between_two_requests(garmin, api, monkeypatch):
    waits: list[float] = []
    monkeypatch.setattr(readings, "PACE", 1.0)
    monkeypatch.setattr(readings.time, "sleep", waits.append)
    ask(api)
    assert len(waits) == 4 and all(0.5 < wait <= 1 for wait in waits)  # before each but the first


# --- what is said about a request ----------------------------------------------

def test_the_key_stays_out_of_what_is_printed_about_a_request():
    assert KEY not in repr(readings.ReadingsRequest(start="2026-12-01", end="2026-12-02", api_key=KEY))


# --- looking at an account's answers ------------------------------------------

def test_shapes_show_names_and_types_but_no_value():
    seen = readings.shape({"hrvSummaries": [{"calendarDate": "2026-12-01", "lastNightAvg": 61, "baseline": {"low": 48.5}, "status": None}], "empty": []})
    assert seen == {"hrvSummaries": ["1 ×", {"calendarDate": "str", "lastNightAvg": "int", "baseline": {"low": "float"}, "status": "NoneType"}], "empty": []}
    assert "2026" not in json.dumps(seen) and "61" not in json.dumps(seen)


def test_printing_the_shapes_asks_each_address_and_prints_no_reading(garmin, monkeypatch, capsys):
    monkeypatch.setenv(readings.KEY_ENV, KEY)
    garmin.activities = [activity(7, datetime.date.today().isoformat())]
    readings.print_shapes(days=3)
    printed = capsys.readouterr().out
    for kind in ("hrv", "sleep", "summary", "activities"):
        assert f"== {kind}: GET " in printed
    assert "values understood: hrv, hrv_status" in printed
    assert "values understood: battery_high, battery_low, resting_hr, steps, stress" in printed
    assert len(garmin.requests) == 5
    assert "activities understood: 1" in printed
    assert '"lastNightAvg": "int"' in printed
    assert KEY not in printed and "25200" not in printed and "BALANCED" not in printed and "Sampleville" not in printed


def test_printing_the_shapes_without_a_key_says_what_to_do(garmin):
    with pytest.raises(SystemExit) as stopped:
        readings.print_shapes()
    assert readings.KEY_ENV in str(stopped.value)


if __name__ == "__main__":
    sys.exit(pytest.main([__file__, "-q"]))
