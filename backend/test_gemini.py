from pathlib import Path
from dotenv import load_dotenv
from google import genai
import os

load_dotenv(Path("backend/.env"))

key = os.getenv("GEMINI_API_KEY")
model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

if not key:
    print("ERROR: API key not found in backend/.env")
    raise SystemExit(1)

print("Testing Gemini connection...")
print("Model:", model)

try:
    client = genai.Client(api_key=key)

    response = client.models.generate_content(
        model=model,
        contents="Reply with exactly: Nova AI is working!"
    )

    print("\nSUCCESS!")
    print(response.text)

except Exception as error:
    print("\nFAILED!")
    print("Error type:", type(error).__name__)
    print("Error details:", str(error))
