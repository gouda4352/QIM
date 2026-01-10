from typing import List, Optional

from fastapi import Depends, FastAPI, HTTPException, UploadFile, File, Form
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import text
import os

from .crypto.bb84 import run_bb84_key_exchange
from .crypto.reconcile import reconcile_key
from .crypto.dft_process import apply_dft_idft
from .crypto.derive_key import derive_final_key
from .crypto.symmetric import decrypt_message, encrypt_message

from .auth import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    authenticate_user,
    create_access_token,
    get_current_user,
    get_password_hash,
)

from .database import Base, engine, get_db
from .models import Conversation, ConversationParticipant, Message, SessionKey, User

app = FastAPI(title="BB84 Messenger Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


Base.metadata.create_all(bind=engine)


class UserCreate(BaseModel):
    username: str
    password: str
    email: Optional[str] = None


class UserOut(BaseModel):
    id: int
    username: str

    class Config:
        orm_mode = True


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class ConversationCreate(BaseModel):
    title: Optional[str] = None
    participant_username: str


class ConversationItemOut(BaseModel):
    id: int
    title: Optional[str]
    participant_username: str
    last_message: Optional[str] = None
    last_message_at: Optional[str] = None
    unread_count: int = 0
    is_pinned: bool = False
    qkd_active: bool = False


class SessionStartRequest(BaseModel):
    conversation_id: int
    n_bits: Optional[int] = None
    test_ratio: Optional[float] = None


class MessageSendRequest(BaseModel):
    conversation_id: int
    text: str


@app.post("/auth/register", response_model=UserOut)
async def register_user(payload: UserCreate, db: Session = Depends(get_db)):
    existing = db.query(User).filter(User.username == payload.username).first()
    if existing:
        raise HTTPException(status_code=400, detail="Username already taken")

    user = User(
        username=payload.username,
        email=payload.email,
        hashed_password=get_password_hash(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@app.post("/auth/token", response_model=Token)
async def login_for_access_token(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    user = authenticate_user(db, form_data.username, form_data.password)
    if not user:
        raise HTTPException(status_code=400, detail="Invalid username or password")
    access_token = create_access_token({"sub": user.username})
    return {"access_token": access_token, "token_type": "bearer"}


@app.get("/me", response_model=UserOut)
async def read_current_user(current_user: User = Depends(get_current_user)):
    return current_user


@app.post("/conversations", response_model=ConversationItemOut)
async def create_conversation(
    payload: ConversationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    peer = db.query(User).filter(User.username == payload.participant_username).first()
    if not peer:
        raise HTTPException(status_code=404, detail="Participant not found")
    # Try to find an existing one-to-one conversation between these two users.
    existing_conversations = (
        db.query(Conversation)
        .join(ConversationParticipant)
        .filter(
            Conversation.is_group == False,  # noqa: E712
            ConversationParticipant.user_id.in_([current_user.id, peer.id]),
        )
        .all()
    )

    for conv in existing_conversations:
        participant_ids = {p.user_id for p in conv.participants}
        if participant_ids == {current_user.id, peer.id}:
            last_msg = (
                db.query(Message)
                .filter(Message.conversation_id == conv.id)
                .order_by(Message.created_at.desc())
                .first()
            )
            last_preview = None
            last_at = None
            if last_msg:
                last_preview = f"📎 {last_msg.file_name or 'file'}" if last_msg.is_file else "New message"
                last_at = last_msg.created_at.isoformat()

            qkd_active = db.query(SessionKey.id).filter(SessionKey.conversation_id == conv.id).first() is not None

            return ConversationItemOut(
                id=conv.id,
                title=conv.title,
                participant_username=peer.username,
                last_message=last_preview,
                last_message_at=last_at,
                unread_count=0,
                is_pinned=False,
                qkd_active=qkd_active,
            )

    conversation = Conversation(title=payload.title, is_group=False)
    db.add(conversation)
    db.flush()

    db.add_all(
        [
            ConversationParticipant(conversation_id=conversation.id, user_id=current_user.id),
            ConversationParticipant(conversation_id=conversation.id, user_id=peer.id),
        ]
    )
    db.commit()
    db.refresh(conversation)

    qkd_active = False
    return ConversationItemOut(
        id=conversation.id,
        title=conversation.title,
        participant_username=peer.username,
        last_message=None,
        last_message_at=None,
        unread_count=0,
        is_pinned=False,
        qkd_active=qkd_active,
    )


@app.get("/conversations", response_model=List[ConversationItemOut])
async def list_conversations(
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    convs = (
        db.query(Conversation)
        .join(ConversationParticipant)
        .filter(ConversationParticipant.user_id == current_user.id)
        .all()
    )

    items: List[ConversationItemOut] = []
    for conv in convs:
        other = (
            db.query(User)
            .join(ConversationParticipant, ConversationParticipant.user_id == User.id)
            .filter(
                ConversationParticipant.conversation_id == conv.id,
                User.id != current_user.id,
            )
            .first()
        )

        last_msg = (
            db.query(Message)
            .filter(Message.conversation_id == conv.id)
            .order_by(Message.created_at.desc())
            .first()
        )
        last_preview = None
        last_at = None
        if last_msg:
            last_preview = f"📎 {last_msg.file_name or 'file'}" if last_msg.is_file else "New message"
            last_at = last_msg.created_at.isoformat()

        qkd_active = db.query(SessionKey.id).filter(SessionKey.conversation_id == conv.id).first() is not None

        items.append(
            ConversationItemOut(
                id=conv.id,
                title=conv.title,
                participant_username=(other.username if other else "Unknown"),
                last_message=last_preview,
                last_message_at=last_at,
                unread_count=0,
                is_pinned=False,
                qkd_active=qkd_active,
            )
        )

    return items


@app.post("/session/start")
async def start_session(
    req: SessionStartRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conversation = db.query(Conversation).filter(Conversation.id == req.conversation_id).first()
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    is_participant = (
        db.query(ConversationParticipant)
        .filter(
            ConversationParticipant.conversation_id == conversation.id,
            ConversationParticipant.user_id == current_user.id,
        )
        .first()
        is not None
    )
    if not is_participant:
        raise HTTPException(status_code=403, detail="Not a participant in this conversation")

    # Only allow one session key per conversation. If key exists, report reused.
    existing_key = (
        db.query(SessionKey)
        .filter(SessionKey.conversation_id == conversation.id)
        .first()
    )
    if existing_key:
        return {"status": "ok", "reused": True}

    n_bits = req.n_bits or 512
    test_ratio = req.test_ratio or 0.2

    success, sifted_bits, qber, raw_len, sifted_len = run_bb84_key_exchange(
        n_bits=n_bits, test_ratio=test_ratio
    )
    if not success:
        return {
            "status": "qber_too_high",
            "qber": qber,
            "raw_key_len": raw_len,
            "sifted_key_len": sifted_len,
        }

    reconciled_bits = reconcile_key(sifted_bits, sifted_bits)
    processed_bits = apply_dft_idft(reconciled_bits)
    key = derive_final_key(processed_bits, length_bytes=32)

    session_key = SessionKey(conversation_id=conversation.id, key_bytes=key)
    db.add(session_key)
    db.commit()
    db.refresh(session_key)

    return {
        "status": "ok",
        "reused": False,
        "qber": qber,
        "raw_key_len": raw_len,
        "sifted_key_len": sifted_len,
        "final_key_bits": len(key) * 8,
        "n_bits": n_bits,
        "test_ratio": test_ratio,
    }


@app.post("/session/rotate")
async def rotate_session_key(
    req: SessionStartRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conversation = db.query(Conversation).filter(Conversation.id == req.conversation_id).first()
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Ensure caller is participant
    is_participant = (
        db.query(ConversationParticipant)
        .filter(
            ConversationParticipant.conversation_id == conversation.id,
            ConversationParticipant.user_id == current_user.id,
        )
        .first()
        is not None
    )
    if not is_participant:
        raise HTTPException(status_code=403, detail="Not a participant in this conversation")

    n_bits = req.n_bits or 512
    test_ratio = req.test_ratio or 0.2

    success, sifted_bits, qber, raw_len, sifted_len = run_bb84_key_exchange(
        n_bits=n_bits, test_ratio=test_ratio
    )
    if not success:
        return {
            "status": "qber_too_high",
            "qber": qber,
            "raw_key_len": raw_len,
            "sifted_key_len": sifted_len,
        }

    reconciled_bits = reconcile_key(sifted_bits, sifted_bits)
    processed_bits = apply_dft_idft(reconciled_bits)
    key = derive_final_key(processed_bits, length_bytes=32)

    # Append a new session key; do not delete old keys (messages reference them)
    session_key = SessionKey(conversation_id=conversation.id, key_bytes=key)
    db.add(session_key)
    db.commit()
    db.refresh(session_key)

    return {
        "status": "ok",
        "rotated": True,
        "qber": qber,
        "raw_key_len": raw_len,
        "sifted_key_len": sifted_len,
        "final_key_bits": len(key) * 8,
        "n_bits": n_bits,
        "test_ratio": test_ratio,
    }


@app.post("/message/send")
async def send_message(
    req: MessageSendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session_key = (
        db.query(SessionKey)
        .filter(SessionKey.conversation_id == req.conversation_id)
        .order_by(SessionKey.created_at.desc())
        .first()
    )
    if not session_key:
        raise HTTPException(status_code=400, detail="No active session for this conversation")

    key = session_key.key_bytes
    nonce, ciphertext, tag = encrypt_message(key, req.text.encode("utf-8"))

    message = Message(
        conversation_id=req.conversation_id,
        sender_id=current_user.id,
        session_key_id=session_key.id,
        text=f"{nonce.hex()}:{ciphertext.hex()}:{tag.hex()}",
        is_file=False,
    )
    db.add(message)
    db.commit()
    return {"status": "ok"}


@app.get("/file/download/{message_id}")
async def download_file(
    message_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    message = db.query(Message).filter(Message.id == message_id).first()
    if not message or not message.is_file or not message.file_path:
        raise HTTPException(status_code=404, detail="File not found")

    # Ensure user is a participant in the conversation
    is_participant = (
        db.query(ConversationParticipant)
        .filter(
            ConversationParticipant.conversation_id == message.conversation_id,
            ConversationParticipant.user_id == current_user.id,
        )
        .first()
        is not None
    )
    if not is_participant:
        raise HTTPException(status_code=403, detail="Not a participant in this conversation")

    # Load session key used for this file
    if not message.session_key:
        raise HTTPException(status_code=400, detail="No session key for this file")

    key = message.session_key.key_bytes

    try:
        with open(message.file_path, "rb") as f:
            data = f.read()
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="File content missing")

    if len(data) < 28:  # 12-byte nonce + 16-byte tag at minimum
        raise HTTPException(status_code=400, detail="Corrupted file data")

    nonce = data[:12]
    tag = data[12:28]
    ciphertext = data[28:]

    try:
        plaintext = decrypt_message(key, nonce, ciphertext, tag)
    except Exception:
        raise HTTPException(status_code=400, detail="Failed to decrypt file")

    def file_iter():
        yield plaintext

    return StreamingResponse(
        file_iter(),
        media_type="application/octet-stream",
        headers={"Content-Disposition": f"inline; filename=\"{message.file_name or 'file'}\""},
    )


@app.get("/message/list")
async def list_messages(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    msgs = (
        db.query(Message)
        .filter(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.asc())
        .all()
    )

    result: List[dict] = []
    for m in msgs:
        # Handle file messages (no need to decrypt here)
        if m.is_file:
            result.append(
                {
                    "id": m.id,
                    "from": m.sender.username,
                    "text": f"[File] {m.file_name or 'file'}",
                    "created_at": m.created_at.isoformat(),
                    "is_file": True,
                    "file_name": m.file_name,
                    "file_size": m.file_size,
                }
            )
            continue

        if not m.text or not m.session_key:
            continue

        try:
            nonce_hex, ct_hex, tag_hex = m.text.split(":", 2)
            plaintext = decrypt_message(
                m.session_key.key_bytes,
                bytes.fromhex(nonce_hex),
                bytes.fromhex(ct_hex),
                bytes.fromhex(tag_hex),
            )
            result.append(
                {
                    "id": m.id,
                    "from": m.sender.username,
                    "text": plaintext.decode("utf-8", errors="replace"),
                    "created_at": m.created_at.isoformat(),
                    "is_file": False,
                }
            )
        except Exception:
            continue

    return {"messages": result}


UPLOAD_DIR = os.getenv("UPLOAD_DIR", "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)


@app.post("/file/upload")
async def upload_file(
    conversation_id: int = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session_key = (
        db.query(SessionKey).filter(SessionKey.conversation_id == conversation_id).first()
    )
    if not session_key:
        raise HTTPException(status_code=400, detail="No active session for this conversation")

    key = session_key.key_bytes
    raw_bytes = await file.read()
    nonce, ciphertext, tag = encrypt_message(key, raw_bytes)

    filename = f"{conversation_id}_{int(os.path.getmtime(UPLOAD_DIR))}_{file.filename}"
    path = os.path.join(UPLOAD_DIR, filename)
    with open(path, "wb") as f:
        f.write(nonce + tag + ciphertext)

    message = Message(
        conversation_id=conversation_id,
        sender_id=current_user.id,
        session_key_id=session_key.id,
        is_file=True,
        file_path=path,
        file_name=file.filename,
        file_size=len(raw_bytes),
    )
    db.add(message)
    db.commit()
    return {"status": "ok"}


@app.get("/")
async def root():
    return {"status": "running"}
