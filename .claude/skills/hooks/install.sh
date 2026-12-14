#!/bin/bash

# Hooks Skill — Dependency Installer
# Installs yt-dlp, Whisper, and ffmpeg so the full workflow runs automatically.

set -e

echo ""
echo "================================================"
echo "  Hooks Skill — Installing Dependencies"
echo "================================================"
echo ""

# ── ffmpeg ────────────────────────────────────────────
if command -v ffmpeg &>/dev/null; then
  echo "✓ ffmpeg already installed"
else
  echo "→ Installing ffmpeg..."
  if command -v brew &>/dev/null; then
    brew install ffmpeg
  else
    echo ""
    echo "ERROR: Homebrew not found. Install it first:"
    echo "  /bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
    exit 1
  fi
  echo "✓ ffmpeg installed"
fi

# ── yt-dlp ────────────────────────────────────────────
if command -v yt-dlp &>/dev/null || [ -f "$HOME/Library/Python/3.9/bin/yt-dlp" ]; then
  echo "✓ yt-dlp already installed"
else
  echo "→ Installing yt-dlp..."
  pip3 install -U yt-dlp
  echo "✓ yt-dlp installed"
fi

# ── Whisper ───────────────────────────────────────────
if command -v whisper &>/dev/null || [ -f "$HOME/Library/Python/3.9/bin/whisper" ]; then
  echo "✓ Whisper already installed"
else
  echo "→ Installing OpenAI Whisper (this may take a minute)..."
  pip3 install -U openai-whisper
  echo "✓ Whisper installed"
fi

echo ""
echo "================================================"
echo "  All dependencies installed. You're ready!"
echo "================================================"
echo ""
echo "Restart Claude Code, then type:"
echo "  /hooks https://www.instagram.com/reel/YOUR_REEL_URL/"
echo ""
