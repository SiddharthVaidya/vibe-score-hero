from fastapi import FastAPI, APIRouter, HTTPException, Header
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict, field_validator
from typing import Dict, List, Literal
import uuid
import re
from datetime import datetime, timezone


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]
admin_pin = os.environ['ADMIN_PIN']

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


QUESTION_TEMPLATE = [
    {
        "key": "winner_team",
        "label": "Match Winner (team name)",
        "answer_type": "text",
        "placeholder": "e.g. India"
    },
    {
        "key": "top_performer",
        "label": "Top Performer",
        "answer_type": "text",
        "placeholder": "e.g. Virat Kohli"
    },
    {
        "key": "max_runs",
        "label": "Highest Runs by a Player",
        "answer_type": "number",
        "placeholder": "e.g. 82"
    },
    {
        "key": "max_wickets",
        "label": "Most Wickets by a Bowler",
        "answer_type": "number",
        "placeholder": "e.g. 4"
    }
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class Question(BaseModel):
    key: str
    label: str
    answer_type: Literal["text", "number"]
    placeholder: str


class MatchCreate(BaseModel):
    name: str = Field(min_length=3, max_length=120)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Match name cannot be empty")
        return normalized


class QuestionUpdateItem(BaseModel):
    label: str = Field(min_length=3, max_length=120)
    answer_type: Literal["text", "number"]
    placeholder: str | None = Field(default=None, max_length=120)

    @field_validator("label")
    @classmethod
    def validate_label(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Question label cannot be empty")
        return normalized

    @field_validator("placeholder")
    @classmethod
    def validate_placeholder(cls, value: str | None) -> str | None:
        if value is None:
            return value
        normalized = value.strip()
        return normalized or None


class MatchQuestionsUpdate(BaseModel):
    questions: List[QuestionUpdateItem]

    @field_validator("questions")
    @classmethod
    def validate_questions_count(cls, value: List[QuestionUpdateItem]) -> List[QuestionUpdateItem]:
        if len(value) < 3 or len(value) > 10:
            raise ValueError("Questions must be between 3 and 10")
        return value


class MatchSummary(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    name: str
    status: Literal["open", "finalized"]
    created_at: str
    updated_at: str
    predictions_count: int


class MatchDetail(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    name: str
    status: Literal["open", "finalized"]
    questions: List[Question]
    created_at: str
    updated_at: str
    actual_stats: Dict[str, str]
    winners: List[str]


class PredictionSubmission(BaseModel):
    participant_name: str = Field(min_length=1, max_length=80)
    answers: Dict[str, str]

    @field_validator("participant_name")
    @classmethod
    def validate_participant_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Participant name cannot be empty")
        return normalized


class PredictionRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    match_id: str
    participant_name: str
    answers: Dict[str, str]
    submitted_at: str


class ResultSubmission(BaseModel):
    actual_stats: Dict[str, str]


class LeaderboardEntry(BaseModel):
    participant_name: str
    points: int
    won_questions: List[str]


class MatchResults(BaseModel):
    match_id: str
    match_name: str
    actual_stats: Dict[str, str]
    winners: List[str]
    question_winners: Dict[str, List[str]]
    leaderboard: List[LeaderboardEntry]


def sanitize_answers(raw_answers: Dict[str, str], questions: List[Dict]) -> Dict[str, str]:
    normalized: Dict[str, str] = {}
    for question in questions:
        key = question["key"]
        value = str(raw_answers.get(key, "")).strip()
        if not value:
            raise HTTPException(status_code=400, detail=f"Missing answer for '{question['label']}'")

        if question["answer_type"] == "number":
            try:
                number = float(value)
            except ValueError as error:
                raise HTTPException(status_code=400, detail=f"'{question['label']}' must be numeric") from error
            normalized[key] = f"{number:g}"
        else:
            normalized[key] = value

    received_keys = set(raw_answers.keys())
    expected_keys = {question["key"] for question in questions}
    if received_keys != expected_keys:
        raise HTTPException(status_code=400, detail="Answer keys do not match the prediction template")

    return normalized


def get_distance(prediction_value: str, actual_value: str, answer_type: str) -> float:
    if answer_type == "number":
        return abs(float(prediction_value) - float(actual_value))
    return 0.0 if prediction_value.strip().lower() == actual_value.strip().lower() else 1.0


def calculate_results(predictions: List[Dict], actual_stats: Dict[str, str], questions: List[Dict]):
    score_board: Dict[str, Dict] = {}
    question_winners: Dict[str, List[str]] = {}

    for prediction in predictions:
        participant = prediction["participant_name"]
        score_board[participant] = {
            "participant_name": participant,
            "points": 0,
            "won_questions": []
        }

    for question in questions:
        key = question["key"]
        label = question["label"]
        answer_type = question["answer_type"]
        actual_value = actual_stats[key]

        participant_distances = []
        for prediction in predictions:
            participant = prediction["participant_name"]
            participant_answer = prediction["answers"][key]
            distance = get_distance(participant_answer, actual_value, answer_type)
            participant_distances.append((participant, distance))

        min_distance = min(distance for _, distance in participant_distances)
        winners_for_question = [
            participant for participant, distance in participant_distances if distance == min_distance
        ]

        question_winners[label] = winners_for_question

        for winner in winners_for_question:
            score_board[winner]["points"] += 1
            score_board[winner]["won_questions"].append(label)

    leaderboard = [LeaderboardEntry(**entry) for entry in score_board.values()]
    leaderboard.sort(key=lambda item: (-item.points, item.participant_name.lower()))
    top_points = leaderboard[0].points if leaderboard else 0
    winners = [entry.participant_name for entry in leaderboard if entry.points == top_points]

    return leaderboard, winners, question_winners


def verify_admin_pin(x_admin_pin: str | None):
    if x_admin_pin != admin_pin:
        raise HTTPException(status_code=401, detail="Only admin can perform this action")


def build_custom_questions(question_items: List[QuestionUpdateItem]) -> List[Dict[str, str]]:
    used_keys: set[str] = set()
    output: List[Dict[str, str]] = []

    for index, item in enumerate(question_items):
        base_key = re.sub(r"[^a-z0-9]+", "_", item.label.strip().lower()).strip("_")
        if not base_key:
            base_key = f"question_{index + 1}"

        key = base_key
        suffix = 2
        while key in used_keys:
            key = f"{base_key}_{suffix}"
            suffix += 1

        used_keys.add(key)
        default_placeholder = "Enter number" if item.answer_type == "number" else "Type your answer"

        output.append(
            {
                "key": key,
                "label": item.label,
                "answer_type": item.answer_type,
                "placeholder": item.placeholder or default_placeholder,
            }
        )

    return output

# Add your routes to the router instead of directly to app
@api_router.get("/")
async def root():
    return {"message": "Cricket Predictor API is live"}

@api_router.post("/matches", response_model=MatchDetail)
async def create_match(payload: MatchCreate, x_admin_pin: str | None = Header(default=None, alias="x-admin-pin")):
    verify_admin_pin(x_admin_pin)
    now_iso = utc_now_iso()
    match_doc = {
        "id": str(uuid.uuid4()),
        "name": payload.name,
        "status": "open",
        "questions": QUESTION_TEMPLATE,
        "created_at": now_iso,
        "updated_at": now_iso,
        "actual_stats": {},
        "winners": []
    }
    await db.matches.insert_one(match_doc)
    return MatchDetail(**match_doc)


@api_router.get("/matches", response_model=List[MatchSummary])
async def get_matches():
    matches = await db.matches.find({}, {"_id": 0}).sort("created_at", -1).to_list(200)
    response: List[MatchSummary] = []
    for match in matches:
        predictions_count = await db.predictions.count_documents({"match_id": match["id"]})
        response.append(
            MatchSummary(
                id=match["id"],
                name=match["name"],
                status=match["status"],
                created_at=match["created_at"],
                updated_at=match["updated_at"],
                predictions_count=predictions_count
            )
        )
    return response


@api_router.get("/matches/{match_id}", response_model=MatchDetail)
async def get_match_details(match_id: str):
    match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    return MatchDetail(**match)


@api_router.put("/matches/{match_id}/questions", response_model=MatchDetail)
async def update_match_questions(
    match_id: str,
    payload: MatchQuestionsUpdate,
    x_admin_pin: str | None = Header(default=None, alias="x-admin-pin")
):
    verify_admin_pin(x_admin_pin)
    match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    if match["status"] != "open":
        raise HTTPException(status_code=400, detail="Questions cannot be edited for finalized matches")

    predictions_count = await db.predictions.count_documents({"match_id": match_id})
    if predictions_count > 0:
        raise HTTPException(status_code=400, detail="Questions can only be edited before first prediction")

    custom_questions = build_custom_questions(payload.questions)
    now_iso = utc_now_iso()

    await db.matches.update_one(
        {"id": match_id},
        {
            "$set": {
                "questions": custom_questions,
                "actual_stats": {},
                "winners": [],
                "updated_at": now_iso,
            }
        },
    )

    updated_match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    return MatchDetail(**updated_match)


@api_router.post("/matches/{match_id}/predictions", response_model=PredictionRecord)
async def submit_match_prediction(match_id: str, payload: PredictionSubmission):
    match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    if match["status"] != "open":
        raise HTTPException(status_code=400, detail="Predictions are closed for this match")

    normalized_answers = sanitize_answers(payload.answers, match["questions"])
    participant_name = payload.participant_name
    participant_key = participant_name.lower()
    now_iso = utc_now_iso()

    existing = await db.predictions.find_one(
        {"match_id": match_id, "participant_key": participant_key},
        {"_id": 0}
    )

    prediction_doc = {
        "id": existing["id"] if existing else str(uuid.uuid4()),
        "match_id": match_id,
        "participant_name": participant_name,
        "participant_key": participant_key,
        "answers": normalized_answers,
        "submitted_at": now_iso
    }

    if existing:
        await db.predictions.update_one(
            {"id": existing["id"]},
            {"$set": prediction_doc}
        )
    else:
        await db.predictions.insert_one(prediction_doc)

    await db.matches.update_one({"id": match_id}, {"$set": {"updated_at": now_iso}})

    return PredictionRecord(
        id=prediction_doc["id"],
        match_id=prediction_doc["match_id"],
        participant_name=prediction_doc["participant_name"],
        answers=prediction_doc["answers"],
        submitted_at=prediction_doc["submitted_at"]
    )


@api_router.get("/matches/{match_id}/predictions", response_model=List[PredictionRecord])
async def get_match_predictions(match_id: str):
    match_exists = await db.matches.find_one({"id": match_id}, {"_id": 0, "id": 1})
    if not match_exists:
        raise HTTPException(status_code=404, detail="Match not found")

    predictions = await db.predictions.find(
        {"match_id": match_id},
        {"_id": 0, "participant_key": 0}
    ).sort("submitted_at", 1).to_list(2000)

    return [PredictionRecord(**prediction) for prediction in predictions]


@api_router.post("/matches/{match_id}/finalize", response_model=MatchResults)
async def finalize_match_results(
    match_id: str,
    payload: ResultSubmission,
    x_admin_pin: str | None = Header(default=None, alias="x-admin-pin")
):
    verify_admin_pin(x_admin_pin)
    match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")

    predictions = await db.predictions.find(
        {"match_id": match_id},
        {"_id": 0, "participant_key": 0}
    ).to_list(2000)

    if not predictions:
        raise HTTPException(status_code=400, detail="No predictions submitted for this match")

    actual_stats = sanitize_answers(payload.actual_stats, match["questions"])
    leaderboard, winners, question_winners = calculate_results(predictions, actual_stats, match["questions"])
    now_iso = utc_now_iso()

    await db.matches.update_one(
        {"id": match_id},
        {
            "$set": {
                "status": "finalized",
                "actual_stats": actual_stats,
                "winners": winners,
                "leaderboard": [entry.model_dump() for entry in leaderboard],
                "question_winners": question_winners,
                "updated_at": now_iso
            }
        }
    )

    return MatchResults(
        match_id=match_id,
        match_name=match["name"],
        actual_stats=actual_stats,
        winners=winners,
        question_winners=question_winners,
        leaderboard=leaderboard
    )


@api_router.get("/matches/{match_id}/results", response_model=MatchResults)
async def get_match_results(match_id: str):
    match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    if match.get("status") != "finalized":
        raise HTTPException(status_code=400, detail="Results are not finalized yet")

    leaderboard_raw = match.get("leaderboard", [])
    leaderboard = [LeaderboardEntry(**entry) for entry in leaderboard_raw]

    return MatchResults(
        match_id=match_id,
        match_name=match["name"],
        actual_stats=match.get("actual_stats", {}),
        winners=match.get("winners", []),
        question_winners=match.get("question_winners", {}),
        leaderboard=leaderboard
    )

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()