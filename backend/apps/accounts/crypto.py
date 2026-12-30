import base64
import hashlib
import io
import os
import secrets
from cryptography.fernet import Fernet
from django.conf import settings
import qrcode
import qrcode.image.svg


def hash_token(raw_token: str) -> str:
    """One-way SHA-256 digest for reset, verification, and backup tokens."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_secure_token(nbytes: int = 32) -> tuple[str, str]:
    """Return (raw_token, token_hash)."""
    raw = secrets.token_urlsafe(nbytes)
    return raw, hash_token(raw)


def _get_fernet() -> Fernet:
    env_key = os.environ.get("MFA_ENCRYPTION_KEY")
    if env_key:
        key_bytes = env_key.encode("utf-8")
    else:
        digest = hashlib.sha256(settings.SECRET_KEY.encode("utf-8")).digest()
        key_bytes = base64.urlsafe_b64encode(digest)
    return Fernet(key_bytes)


def encrypt_mfa_secret(secret: str) -> str:
    return _get_fernet().encrypt(secret.encode("utf-8")).decode("utf-8")


def decrypt_mfa_secret(encrypted_secret: str) -> str:
    return _get_fernet().decrypt(encrypted_secret.encode("utf-8")).decode("utf-8")


def generate_totp_qr_svg_data_uri(provisioning_uri: str) -> str:
    img = qrcode.make(provisioning_uri, image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/svg+xml;base64,{encoded}"
