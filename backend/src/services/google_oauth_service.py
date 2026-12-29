"""
Google OAuth Service
Handles Google OAuth token verification and user extraction
"""

import logging
import os
import re
import threading
import time
from typing import Dict, Any
from fastapi import HTTPException, status
from google.auth import exceptions as google_exceptions
from google.auth.transport import requests
from google.oauth2 import id_token

logger = logging.getLogger(__name__)

# Google OAuth Configuration
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID")

GOOGLE_TIMEOUT_SECONDS = 5
# Google says how long its certificates may be kept; stay inside these limits.
CERTS_MIN_AGE_SECONDS = 60
CERTS_MAX_AGE_SECONDS = 6 * 60 * 60
# After a failed download, fail at once for a while instead of making every
# login wait for its own timeout.
CERTS_RETRY_SECONDS = 5


class CachedCertsRequest:
    """Downloads Google's certificates once and reuses them until they expire.

    google-auth downloads them again for every token, valid or not.
    """

    def __init__(self) -> None:
        self._download = requests.Request()
        self._lock = threading.Lock()
        self._response = None
        self._expires_at = 0.0
        self._retry_at = 0.0

    def __call__(self, url, method="GET", **_):
        with self._lock:
            now = time.monotonic()
            if self._response is not None and now < self._expires_at:
                return self._response
            if now < self._retry_at:
                raise google_exceptions.TransportError("Google was unreachable a moment ago")
            try:
                response = self._download(url, method=method, timeout=GOOGLE_TIMEOUT_SECONDS)
                if response.status != 200:
                    raise google_exceptions.TransportError(f"Google answered HTTP {response.status}")
            except google_exceptions.TransportError:
                self._retry_at = time.monotonic() + CERTS_RETRY_SECONDS
                raise
            self._response = response
            self._expires_at = time.monotonic() + self._max_age(response)
            return response

    @staticmethod
    def _max_age(response) -> int:
        found = re.search(r"max-age=(\d{1,9})", response.headers.get("cache-control") or "")
        seconds = int(found.group(1)) if found else 0
        return min(max(seconds, CERTS_MIN_AGE_SECONDS), CERTS_MAX_AGE_SECONDS)


_certs_request = CachedCertsRequest()


class GoogleOAuthService:
    """Google OAuth service for token verification and user data extraction"""
    
    @staticmethod
    def verify_token(token: str) -> Dict[str, Any]:
        """
        Verify Google ID token against Google's public keys
        
        Args:
            token: Google ID token from frontend
            
        Returns:
            Token info including user data
            
        Raises:
            HTTPException: If token is invalid or verification fails
        """
        if not GOOGLE_CLIENT_ID:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="GOOGLE_CLIENT_ID not configured"
            )
        
        try:
            # Verify the token against Google's public keys
            idinfo = id_token.verify_oauth2_token(token, _certs_request, GOOGLE_CLIENT_ID)
            
            if idinfo.get("aud") != GOOGLE_CLIENT_ID:
                raise ValueError("Token audience mismatch")
                
            return idinfo
            
        except google_exceptions.TransportError as e:
            logger.warning("Could not get Google's certificates: %.200r", e)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Google login is unavailable right now"
            ) from e
        except Exception as e:
            # The reason stays in the log, shortened: it can contain the token.
            logger.warning("Google token refused: %.200r", e)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Google login failed"
            ) from e
    
    @staticmethod
    def extract_user_info(token_info: Dict[str, Any]) -> Dict[str, Any]:
        """Extract user information from Google token"""
        name_parts = token_info.get("name", "User").split(" ", 1)
        
        return {
            "provider_id": token_info.get("sub"),
            "email": token_info.get("email"),
            "email_verified": token_info.get("email_verified") in (True, "true"),
            "first_name": name_parts[0] if name_parts else "User",
            "last_name": name_parts[1] if len(name_parts) > 1 else None,
            "picture": token_info.get("picture"),
        }


google_oauth_service = GoogleOAuthService()
