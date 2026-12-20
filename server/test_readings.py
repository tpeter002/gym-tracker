# /// script
# requires-python = ">=3.11"
# dependencies = ["fastapi", "httpx", "pytest"]
# ///
"""Tests for readings.py: fetching what a Garmin watch measured.

    uv run server/test_readings.py

Nothing here talks to Garmin: its Personal API is an in-process stand-in that
records what it is asked. The answers it gives are made up, in the shapes
Garmin Connect is known to use — what a real account returns is still to be
checked with `uv run server/analyzer.py --garmin-shapes`.
"""

from __future__ import annotations

import base64
import datetime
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


class Garmin:
    """Stands in for personal.connectapi.garmin.com: one made-up day after another, and every request kept."""

    def __init__(self, monkeypatch) -> None:
        self.requests: list[httpx.Request] = []
        self.tokens = [token(name="one"), token(name="two")]
        self.issued = 0
        self.key_status = 200
        self.refuse: dict[str, int] = {}  # a piece of a path → the status every request to it gets
        self.reject_token: str | None = None  # a token that is turned away, as one revoked early would be
        self.empty: set[str] = set()  # days the watch wasn't worn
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
                return httpx.Response(status, text=f"no, and here is the key back: {KEY}")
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
                {"dailySleepDTO": {"calendarDate": day, "sleepTimeSeconds": 25_200 + 600 * index, "napTimeSeconds": 0,
                                   "deepSleepSeconds": 5000, "sleepScores": {"overall": {"value": 70 + index, "qualifierKey": "FAIR"}}}}
                for index, day in enumerate(days_between(params["startDate"], params["endDate"])) if day not in self.empty])
        if path == "/usersummary-service/v2/dailysummaries":
            return httpx.Response(200, json={"data": [
                {"calendarDate": day, "restingHeartRate": 50 + index, "averageStressLevel": 30, "totalSteps": 8000,
                 "bodyBatteryHighestValue": 88, "bodyBatteryLowestValue": 20}
                for index, day in enumerate(days_between(params["startDate"], params["endDate"])) if day not in self.empty]})
        if path.startswith("/usersummary-service/stats/stress/daily/"):
            start, end = path.split("/")[-2:]
            return httpx.Response(200, json=[{"calendarDate": day, "values": {"overallStressLevel": 44, "highStressDuration": 600}}
                                             for day in days_between(start, end) if day not in self.empty])
        if path == "/wellness-service/wellness/bodyBattery/reports/daily":
            return httpx.Response(200, json=[
                {"date": day, "charged": 60, "drained": 55, "bodyBatteryValuesArray": [[1, 35], [2, 92], [3, 18]]}
                for day in days_between(params["startDate"], params["endDate"]) if day not in self.empty])
        return httpx.Response(404, text="Not Found")

    def paths(self) -> list[str]:
        return [request.url.path for request in self.requests]


@pytest.fixture(autouse=True)
def clean_slate(monkeypatch):
    """Each test starts with no token in memory and no key in the environment."""
    readings._tokens.clear()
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
    assert [day["date"] for day in body["days"]] == ["2026-12-01", "2026-12-02", "2026-12-03"]
    assert body["days"][1] == {
        "date": "2026-12-02",
        "hrv": 56, "hrv_status": "balanced",
        "sleep_seconds": 25_800, "sleep_score": 71,
        "resting_hr": 51,
        "stress": 30,  # the day's summary has it, so the separate stress answer adds nothing
        "battery_high": 88, "battery_low": 20,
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


def test_a_long_span_is_asked_for_four_weeks_at_a_time(garmin, api):
    answer = ask(api, "2026-09-01", "2026-10-10")  # 40 days
    assert len(answer.json()["days"]) == 40
    hrv = [path for path in garmin.paths() if path.startswith("/hrv-service/")]
    assert hrv == ["/hrv-service/hrv/daily/2026-09-01/2026-09-28", "/hrv-service/hrv/daily/2026-09-29/2026-10-10"]
    sleep = [dict(request.url.params) for request in garmin.requests if "sleep-service" in request.url.path]
    assert sleep == [{"startDate": "2026-09-01", "endDate": "2026-09-28"}, {"startDate": "2026-09-29", "endDate": "2026-10-10"}]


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
    assert readings.read_hrv({"lastNightAvg": True}) == {"hrv": None, "hrv_status": None}  # true is not a number
    assert readings.read_hrv({"hrvSummary": {"lastNightAvg": 48.5, "status": "LOW"}}) == {"hrv": 48.5, "hrv_status": "low"}
    assert readings.read_sleep({"sleepTimeSeconds": 600})["sleep_seconds"] is None  # ten minutes is not a night
    assert readings.read_sleep({"sleepTimeSeconds": 90_000})["sleep_seconds"] is None
    assert readings.read_summary({"restingHeartRate": 400, "averageStressLevel": -1}) == {
        "resting_hr": None, "stress": None, "battery_high": None, "battery_low": None}


def test_values_are_found_under_the_other_names_garmin_uses():
    assert readings.read_sleep({"sleepTimeSeconds": 27_000, "overallSleepScore": {"value": 82}}) == {"sleep_seconds": 27_000, "sleep_score": 82}
    assert readings.read_sleep({"totalSleepSeconds": 27_000, "sleepScore": 64}) == {"sleep_seconds": 27_000, "sleep_score": 64}
    assert readings.read_stress({"values": {"overallStressLevel": 37}}) == {"stress": 37}
    assert readings.read_summary({"restingHeartRateInBeatsPerMinute": 47})["resting_hr"] == 47
    # Body Battery by its samples when the day has no totals; a sample may carry a word between its time and its level.
    assert readings.read_battery({"bodyBatteryValuesArray": [[1, "ACTIVE", 41, 1.0], [2, "SLEEP", 97, 1.0], [3, None]]}) == {
        "battery_high": 97, "battery_low": 41}
    assert readings.read_battery({"bodyBatteryValuesArray": []}) == {"battery_high": None, "battery_low": None}


def test_records_are_found_however_the_answer_wraps_them():
    wrapped = {"data": {"items": [{"date": "2026-12-01T00:00:00", "x": 1}, {"calendarDate": "2026-12-02"}, {"noDate": True}]}}
    assert [day for day, _ in readings.day_records(wrapped)] == ["2026-12-01", "2026-12-02"]
    assert list(readings.day_records(None)) == []
    assert list(readings.day_records("2026-12-01")) == []
    # A value inside a list of samples is not the day's value.
    assert readings.find({"samples": [{"restingHeartRate": 99}], "inner": {"restingHeartRate": 51}}, "restingHeartRate") == 51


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


def test_being_limited_stops_asking_and_keeps_what_was_read(garmin, api):
    garmin.refuse = {"/sleep-service/": 429}
    body = ask(api).json()
    assert [day["hrv"] for day in body["days"]] == [55, 56, 57]
    assert body["problems"] == ["sleep: Garmin is limiting requests right now; try again in an hour."]
    assert not any("usersummary" in path or "wellness" in path for path in garmin.paths())  # it stopped there


def test_with_nothing_read_the_refusal_is_the_answer(garmin, api):
    garmin.refuse = {"/hrv-service/": 429}
    answer = ask(api)
    assert answer.status_code == 429 and "limiting" in answer.json()["detail"]


def test_garmin_out_of_reach_is_a_502(garmin, api):
    garmin.failure = httpx.ConnectError("no route")
    answer = ask(api)
    assert answer.status_code == 502 and "couldn't be reached" in answer.json()["detail"]


def test_an_answer_with_nothing_in_it_is_no_days_and_no_problem(garmin, api):
    garmin.refuse = {"/hrv-service/": 204, "/sleep-service/": 404, "usersummary": 204, "wellness": 204}
    assert ask(api).json() == {"days": [], "problems": []}


@pytest.mark.parametrize("start, end", [
    ("2026-12-03", "2026-12-01"),  # backwards
    ("2025-01-01", "2026-12-01"),  # too long
    ("2026-02-30", "2026-03-01"),  # no such day
    ("yesterday", "today"),
])
def test_a_span_that_makes_no_sense_is_refused_before_garmin_is_asked(garmin, api, start, end):
    assert ask(api, start, end).status_code == 422
    assert garmin.requests == []


def test_the_key_stays_out_of_what_is_printed_about_a_request():
    assert KEY not in repr(readings.ReadingsRequest(start="2026-12-01", end="2026-12-02", api_key=KEY))


# --- looking at an account's answers ------------------------------------------

def test_shapes_show_names_and_types_but_no_value():
    seen = readings.shape({"hrvSummaries": [{"calendarDate": "2026-12-01", "lastNightAvg": 61, "baseline": {"low": 48.5}, "status": None}], "empty": []})
    assert seen == {"hrvSummaries": ["1 ×", {"calendarDate": "str", "lastNightAvg": "int", "baseline": {"low": "float"}, "status": "NoneType"}], "empty": []}
    assert "2026" not in json.dumps(seen) and "61" not in json.dumps(seen)


def test_printing_the_shapes_asks_each_address_and_prints_no_reading(garmin, monkeypatch, capsys):
    monkeypatch.setenv(readings.KEY_ENV, KEY)
    readings.print_shapes(days=3)
    printed = capsys.readouterr().out
    for kind in ("hrv", "sleep", "summary", "stress", "battery"):
        assert f"== {kind}: GET " in printed
    assert "values understood: hrv, hrv_status" in printed
    assert '"lastNightAvg": "int"' in printed
    assert KEY not in printed and "25200" not in printed and "BALANCED" not in printed


def test_printing_the_shapes_without_a_key_says_what_to_do(garmin):
    with pytest.raises(SystemExit) as stopped:
        readings.print_shapes()
    assert readings.KEY_ENV in str(stopped.value)


if __name__ == "__main__":
    sys.exit(pytest.main([__file__, "-q"]))
