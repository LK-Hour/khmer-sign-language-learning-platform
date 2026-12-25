"""
Facebook OAuth Service
Handles Facebook OAuth token verification and user extraction
"""

import logging
import os
import requests
from typing import Dict, Any
from fastapi import HTTPException, status

logger = logging.getLogger(__name__)

# Facebook OAuth Configuration
FACEBOOK_APP_ID = os.getenv("FACEBOOK_APP_ID")
FACEBOOK_APP_SECRET = os.getenv("FACEBOOK_APP_SECRET")
FACEBOOK_API_VERSION = "v18.0"


class FacebookOAuthService:
    """Facebook OAuth service for token verification and user data extraction"""
    
    @staticmethod
    def verify_token(token: str) -> Dict[str, Any]:
        """
        Verify Facebook access token and get user info from Graph API
        
        Args:
            token: Facebook access token from frontend
            
        Returns:
            User info from Facebook Graph API
            
        Raises:
            HTTPException: If token is invalid or API call fails
        """
        if not FACEBOOK_APP_ID or not FACEBOOK_APP_SECRET:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Facebook OAuth not configured"
            )
        
        try:
            # First verify the token is valid
            token_debug_url = f"https://graph.facebook.com/{FACEBOOK_API_VERSION}/debug_token"
            debug_params = {
                "input_token": token,
                "access_token": f"{FACEBOOK_APP_ID}|{FACEBOOK_APP_SECRET}"
            }
            
            debug_response = requests.get(token_debug_url, params=debug_params, timeout=5)
            debug_response.raise_for_status()
            debug_data = debug_response.json()
            
            token_data = debug_data.get("data", {})
            if not token_data.get("is_valid"):
                raise ValueError("Token is not valid")
            # A token the user gave to some other app must not log them in here.
            if str(token_data.get("app_id")) != FACEBOOK_APP_ID:
                raise ValueError("Token was issued for a different app")
            
            # Get user info from Graph API
            user_info_url = f"https://graph.facebook.com/{FACEBOOK_API_VERSION}/me"
            params = {
                "access_token": token,
                "fields": "id,name,email,picture.type(large)",
            }
            
            response = requests.get(user_info_url, params=params, timeout=5)
            response.raise_for_status()

            profile = response.json()
            profile_id = profile.get("id")
            if not profile_id or str(token_data.get("user_id")) != str(profile_id):
                raise ValueError("Token does not match the profile")
            return profile
            
        except requests.RequestException as e:
            # Never echo str(e): it embeds the request URL, whose query string
            # carries the app secret and the user's access token.
            response_status = getattr(getattr(e, "response", None), "status_code", None)
            reason = (
                f"Facebook responded with HTTP {response_status}"
                if response_status is not None
                else f"could not reach Facebook ({type(e).__name__})"
            )
            logger.warning("Facebook token verification failed: %s", reason)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Facebook token verification failed: {reason}"
            )
        except ValueError as e:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid Facebook token: {str(e)}"
            )
    
    @staticmethod
    def extract_user_info(user_data: Dict[str, Any]) -> Dict[str, Any]:
        """Extract user information from Facebook response"""
        name_parts = user_data.get("name", "User").split(" ", 1)
        picture_url = None
        
        if "picture" in user_data and "data" in user_data["picture"]:
            picture_url = user_data["picture"]["data"].get("url")
        
        return {
            "provider_id": user_data.get("id"),
            "email": user_data.get("email"),
            # Facebook does not say whether the address was confirmed.
            "email_verified": False,
            "first_name": name_parts[0] if name_parts else "User",
            "last_name": name_parts[1] if len(name_parts) > 1 else None,
            "picture": picture_url,
        }


facebook_oauth_service = FacebookOAuthService()
