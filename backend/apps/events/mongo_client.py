import logging
from django.conf import settings
from pymongo import MongoClient
from pymongo.errors import PyMongoError

try:
    import certifi
except ImportError:
    certifi = None

logger = logging.getLogger(__name__)


def _build_mongo_client(server_selection_ms: int = 1500, connect_ms: int = 1500, socket_ms: int = 2500):
    uri = getattr(settings, "MONGODB_URI", "")
    if not uri:
        return None
    kwargs = {
        "serverSelectionTimeoutMS": server_selection_ms,
        "connectTimeoutMS": connect_ms,
        "socketTimeoutMS": socket_ms,
    }
    if certifi and (uri.startswith("mongodb+srv://") or "tls=true" in uri.lower()):
        kwargs["tlsCAFile"] = certifi.where()
    return MongoClient(uri, **kwargs)


def get_mongo_database():
    """Return a MongoDB database handle or None if unavailable.

    Uses short timeouts so MongoDB connectivity issues never block API requests
    or affect committed PostgreSQL transactions. Never logs connection URIs.
    """
    try:
        client = _build_mongo_client()
        if client is None:
            return None
        return client[settings.MONGODB_DB_NAME]
    except PyMongoError as exc:
        logger.warning("MongoDB client initialization failed (%s)", type(exc).__name__)
        return None


def check_mongo_health() -> dict:
    try:
        client = _build_mongo_client(server_selection_ms=1000, connect_ms=1000, socket_ms=1500)
        if client is None:
            return {"status": "unconfigured", "detail": "MONGODB_URI not set"}
        client.admin.command("ping")
        return {"status": "healthy"}
    except Exception as exc:
        logger.warning("MongoDB health check failed (%s)", type(exc).__name__)
        return {"status": "unhealthy", "detail": "Unavailable"}
