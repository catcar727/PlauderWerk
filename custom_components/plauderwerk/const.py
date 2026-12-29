"""Konstanten der Push-Brücke."""

DOMAIN = "plauderwerk"
APP_ID = "de.hitzler.plauderwerk"

CONF_SERVICE_ACCOUNT = "service_account"
CONF_FIREBASE = "firebase"
CONF_BROWSERS = "browsers"

MOBILE_APP = "mobile_app"

TOKEN_URL = "https://oauth2.googleapis.com/token"
FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
FCM_URL = "https://fcm.googleapis.com/v1/projects/{project}/messages:send"

PUSH_PATH = "/api/plauderwerk/push"
MESSAGE_PATH = "/api/plauderwerk/message/{message_id}"

# So lange hält Home Assistant den Text bereit, bis die App ihn abholt.
MESSAGE_TTL = 24 * 3600
MAX_MESSAGES = 500
