# Hooks Database Skill
### A Claude Code Skill by [@tenfoldmarc](https://www.instagram.com/tenfoldmarc)

See a reel with a fire hook? Drop the link. Claude transcribes it, extracts the opening hook, and saves it to your personal swipe file — forever.

**Your hooks database grows every time you use it. Your scripts get better every time you write one.**

---

## What It Does

1. You type `/hooks [instagram_reel_url]`
2. Claude downloads and transcribes the reel
3. Extracts the opening hook (first 5–10 seconds)
4. Identifies the hook type and why it works
5. Saves it to your local hooks database
6. When writing scripts with `/script`, Claude reads your database for inspiration

---

## Requirements

- A Mac computer
- [Claude Code](https://claude.ai/code) installed
- Python 3 (pre-installed on Mac)
- Homebrew (for ffmpeg) — [install here](https://brew.sh) if you don't have it

The install script handles everything else (yt-dlp, Whisper, ffmpeg) automatically.

---

## Install — Step by Step

### Step 1 — Open Terminal

**On Mac:** Press `Command + Space`, type `Terminal`, hit Enter.

### Step 2 — Clone the skill

```bash
git clone https://github.com/tenfoldmarc/hooks-skill ~/.claude/skills/hooks-skill
```

### Step 3 — Run the installer

This installs yt-dlp, Whisper, and ffmpeg — everything Claude needs to download and transcribe reels.

```bash
bash ~/.claude/skills/hooks-skill/install.sh
```

It will tell you when it's done.

### Step 4 — Restart Claude Code

Close Claude Code completely and reopen it.

### Step 5 — Use it

Open Claude Code and type:

```
/hooks https://www.instagram.com/reel/YOUR_REEL_URL/
```

Claude will download, transcribe, extract the hook, and save it automatically.

---

## Where Your Hooks Are Saved

```
~/Documents/Claude/hooks/hooks-database.md
```

This file lives on your machine and is never touched by git updates. Your database only grows — it never resets.

---

## Hook Types Claude Identifies

| Type | What it means |
|---|---|
| Bold Claim | Makes a strong, surprising statement |
| Curiosity Gap | Withholds info to create pull |
| Contrarian | Challenges a widely held belief |
| Tool Discovery | "X is insane / I can't live without X" |
| Result Lead | Opens with an outcome or number |
| Pain Agitation | Names a frustration the viewer has |
| Identity Call-out | Speaks directly to a specific person |

---

## How It Makes Your Scripts Better

Every time you run `/script`, Claude reads your hooks database first. It studies the patterns — the hook types that perform, the mechanisms that stop the scroll — and applies them to your new script.

The more hooks you save, the smarter your scripts get.

---

## Troubleshooting

**"git: command not found"**
```bash
xcode-select --install
```
A popup will appear — click Install. Then try again.

**"The reel won't download"**
Some reels are private or require login. Try a public reel URL instead.

**Claude doesn't recognize /hooks**
Make sure you fully closed and reopened Claude Code after installing.

---

Built by [@tenfoldmarc](https://www.instagram.com/tenfoldmarc) — follow for more Claude Code automations for business owners.
