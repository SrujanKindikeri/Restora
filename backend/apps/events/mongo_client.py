import logging
from django.conf import settings
from pymongo import MongoClient
from pymongo.errors import PyMongoError

logger = logging.getLogger(__name__)


def get_mongo_database():
    """Return a MongoDB database handle or None if unavailable.

    Uses short timeouts so MongoDB connectivity issues never block API requests
    or affect committed PostgreSQL transactions.
    """
    try:
        client = MongoClient(
            settings.MONGO_URI,
            serverSelectionTimeoutMS=1500,
            connectTimeoutMS=1500,
            socketTimeoutMS=2500,
        )
        return client[settings.MONGO_DB_NAME]
    except PyMongoError as exc:
        logger.warning("MongoDB client initialization failed: %s", exc)
        return None


def check_mongo_health() -> dict:
    try:
        client = MongoClient(
            settings.MONGO_URI,
            serverSelectionTimeoutMS=1000,
            connectTimeoutMS=1000,
        )
        client.admin.command("ping")
        return {"status": "healthy"}
    except Exception as exc:
        logger.warning("MongoDB health check failed: %s", exc)
        return {"status": "unhealthy", "detail": "Unavailable"}
