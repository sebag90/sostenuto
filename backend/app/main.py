import os
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi import Path as FastAPIPath
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from passlib.context import CryptContext
from pypdf import PdfReader
from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker
from starlette.middleware.sessions import SessionMiddleware

from .schemas import AnnotationUpdate, LoginRequest, ScoreUpdate

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql+psycopg://dev:dev@postgres:5432/app")
DATA_DIR = Path(os.getenv("DATA_DIR", "./data"))
SCORE_DIR = DATA_DIR / "scores"
SCORE_DIR.mkdir(parents=True, exist_ok=True)
HTPASSWD_FILE = Path(os.getenv("HTPASSWD_FILE", "./auth/htpasswd"))
STATIC_DIR = Path(os.getenv("STATIC_DIR", Path(__file__).resolve().parents[2] / "static"))
MAX_UPLOAD_BYTES = 50 * 1024 * 1024

engine = __import__("sqlalchemy").create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


class Score(Base):
    __tablename__ = "scores"

    id: Mapped[int] = mapped_column(primary_key=True)
    composer: Mapped[str] = mapped_column(String(200), index=True)
    collection: Mapped[str | None] = mapped_column(String(200), nullable=True)
    title: Mapped[str] = mapped_column(String(200))
    storage_name: Mapped[str] = mapped_column(String(200))
    page_count: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    annotations: Mapped[list["Annotation"]] = relationship(back_populates="score", cascade="all, delete-orphan")


class Annotation(Base):
    __tablename__ = "annotations"
    __table_args__ = (UniqueConstraint("score_id", "username", "page", name="uq_annotation_user_page"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    score_id: Mapped[int] = mapped_column(ForeignKey("scores.id", ondelete="CASCADE"), index=True)
    username: Mapped[str] = mapped_column(String(100), index=True)
    page: Mapped[int] = mapped_column()
    strokes: Mapped[list[dict]] = mapped_column(JSONB, default=list)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    score: Mapped[Score] = relationship(back_populates="annotations")


Base.metadata.create_all(bind=engine)

app = FastAPI(title="Sostenuto")
app.add_middleware(
    SessionMiddleware,
    secret_key=os.getenv("SECRET_KEY", "dev-only-change-me"),
    same_site="lax",
    https_only=False,
    max_age=60 * 60 * 24 * 7,
)
pwd_context = CryptContext(schemes=["bcrypt", "apr_md5_crypt"], deprecated="auto")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def current_user(request: Request) -> str:
    username = request.session.get("username")
    if not username:
        raise HTTPException(status_code=401, detail="Please sign in.")
    return username


def password_matches(username: str, password: str) -> bool:
    if not HTPASSWD_FILE.exists():
        return False
    for line in HTPASSWD_FILE.read_text().splitlines():
        name, separator, hashed = line.partition(":")
        if separator and name == username:
            try:
                return pwd_context.verify(password, hashed)
            except ValueError:
                return False
    return False


def get_score(db, score_id: int) -> Score:
    score = db.get(Score, score_id)
    if not score:
        raise HTTPException(status_code=404, detail="Score not found.")
    return score


def score_dict(score: Score) -> dict:
    return {
        "id": score.id,
        "composer": score.composer,
        "collection": score.collection,
        "title": score.title,
        "page_count": score.page_count,
        "created_at": score.created_at.isoformat() if score.created_at else None,
        "updated_at": score.updated_at.isoformat() if score.updated_at else None,
    }


@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/auth/login")
def login(payload: LoginRequest, request: Request):
    username = payload.username.strip()
    if not password_matches(username, payload.password):
        raise HTTPException(status_code=401, detail="Invalid username or password.")
    request.session.clear()
    request.session["username"] = username
    return {"user": username}


@app.post("/api/auth/logout")
def logout(request: Request):
    request.session.clear()
    return {"ok": True}


@app.get("/api/auth/me")
def me(request: Request):
    return {"user": request.session.get("username")}


@app.get("/api/scores")
def list_scores(db=Depends(get_db), username: str = Depends(current_user)):
    scores = db.query(Score).order_by(Score.composer, Score.collection, Score.title).all()
    return [score_dict(score) for score in scores]


@app.post("/api/scores", status_code=201)
async def upload_score(
    composer: str = Form(...),
    collection: str | None = Form(None),
    title: str | None = Form(None),
    file: UploadFile = File(...),
    db=Depends(get_db),
    username: str = Depends(current_user),
):
    composer = composer.strip()
    if not composer:
        raise HTTPException(status_code=422, detail="Composer is required.")
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Choose a PDF file.")

    storage_name = f"{uuid.uuid4().hex}.pdf"
    destination = SCORE_DIR / storage_name
    size = 0
    try:
        with destination.open("wb") as buffer:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="PDFs must be 50 MB or smaller.")
                buffer.write(chunk)
        page_count = len(PdfReader(str(destination)).pages)
    except HTTPException:
        destination.unlink(missing_ok=True)
        raise
    except Exception:
        destination.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="The uploaded file is not a readable PDF.")
    finally:
        await file.close()

    score = Score(
        composer=composer,
        collection=collection.strip() if collection and collection.strip() else None,
        title=(title or Path(file.filename).stem).strip() or Path(file.filename).stem,
        storage_name=storage_name,
        page_count=page_count,
    )
    db.add(score)
    try:
        db.commit()
        db.refresh(score)
    except Exception:
        db.rollback()
        destination.unlink(missing_ok=True)
        raise
    return score_dict(score)


@app.patch("/api/scores/{score_id}")
def update_score(score_id: int, payload: ScoreUpdate, db=Depends(get_db), username: str = Depends(current_user)):
    score = get_score(db, score_id)
    for field in payload.model_fields_set:
        value = getattr(payload, field)
        if field == "collection":
            value = value.strip() if value and value.strip() else None
        else:
            if value is None or not value.strip():
                raise HTTPException(status_code=422, detail=f"{field.title()} cannot be empty.")
            value = value.strip()
        setattr(score, field, value)
    db.commit()
    db.refresh(score)
    return score_dict(score)


@app.delete("/api/scores/{score_id}")
def delete_score(score_id: int, db=Depends(get_db), username: str = Depends(current_user)):
    score = get_score(db, score_id)
    storage_name = score.storage_name
    db.delete(score)
    db.commit()
    (SCORE_DIR / storage_name).unlink(missing_ok=True)
    return {"ok": True}


@app.get("/api/scores/{score_id}/file")
def score_file(score_id: int, db=Depends(get_db), username: str = Depends(current_user)):
    score = get_score(db, score_id)
    path = SCORE_DIR / score.storage_name
    if not path.exists():
        raise HTTPException(status_code=404, detail="The PDF file is missing.")
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=f"{score.title}.pdf",
        content_disposition_type="inline",
        headers={"Cache-Control": "private, max-age=86400, immutable"},
    )


@app.get("/api/scores/{score_id}/annotations")
def list_annotations(score_id: int, db=Depends(get_db), username: str = Depends(current_user)):
    get_score(db, score_id)
    rows = db.query(Annotation).filter_by(score_id=score_id, username=username).all()
    return [{"page": row.page, "strokes": row.strokes} for row in rows]


@app.put("/api/scores/{score_id}/annotations/{page}")
def save_annotations(
    score_id: int,
    page: int = FastAPIPath(ge=1),
    payload: AnnotationUpdate = ...,
    db=Depends(get_db),
    username: str = Depends(current_user),
):
    score = get_score(db, score_id)
    if score.page_count and page > score.page_count:
        raise HTTPException(status_code=400, detail="Page is outside this PDF.")
    strokes = [stroke.model_dump() for stroke in payload.strokes]
    row = db.query(Annotation).filter_by(score_id=score_id, username=username, page=page).first()
    if row:
        row.strokes = strokes
    else:
        row = Annotation(score_id=score_id, username=username, page=page, strokes=strokes)
        db.add(row)
    db.commit()
    return {"page": page, "strokes": strokes}


if (STATIC_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not found.")
    if not STATIC_DIR.exists():
        raise HTTPException(status_code=404, detail="Frontend build not found.")
    root = STATIC_DIR.resolve()
    candidate = (STATIC_DIR / full_path).resolve()
    if candidate.is_file() and (candidate == root or root in candidate.parents):
        return FileResponse(candidate)
    index = STATIC_DIR / "index.html"
    if not index.exists():
        raise HTTPException(status_code=404, detail="Frontend build not found.")
    return FileResponse(index)
