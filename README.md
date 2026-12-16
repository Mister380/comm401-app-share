# COMM 401 final exam practice app

A free study app for the COMM 401 (Business & Corporate Strategy) final on 19 December 2026. It has 42 short lessons, 288 practice questions, written mini-cases with marking rubrics, and timed mock exams. It runs on your own computer, works offline and starts empty.

## Get it
On this page, press the green **Code** button → **Download ZIP**, then unzip it. No GitHub account is needed. Or, in a terminal:

```
git clone https://github.com/Mister380/comm401-app-share.git
```

## Run it
**Quickest, on any computer:** double-click `index.html`. Your answers are saved in that browser only.

**On a Mac, with answers saved to a file (recommended):**
1. Double-click `Open COMM 401.command`. The app opens in your browser at `http://127.0.0.1:8461/`.
2. If macOS blocks the file, open System Settings → Privacy & Security and choose **Open Anyway**. Or open Terminal, type `bash `, drag the file into the window and press Enter.
3. You can close the Terminal window. After a restart of the Mac, double-click the file again.

This needs Python 3 and nothing else. If macOS offers to install the Command Line Tools, accept: they include Python.

**On Windows or Linux, with answers saved to a file:** in a terminal in this folder, run `python tools/serve.py` (or `python3 tools/serve.py`), then open `http://127.0.0.1:8461/`. Keep the terminal open. Not tested on Windows or Linux yet.

## First steps
1. Settings: check the exam date, start time and your writing minutes.
2. Plan: the dates run from 13 to 19 December. If you start late, take the Diagnostic, then use Lessons, Practice and Mock exam in any order.

## Your progress
- Nothing is sent anywhere. With the launcher, answers are saved in `progress/progress.json` in this folder.
- Settings has Export, Import and Reset.
- `.gitignore` keeps progress files and exports out of git.

## If it does not start
- Run `python3 tools/serve.py` in this folder and read the error.
- "Address already in use": another copy of the app is running. Close it, or restart the computer.

## Change the content
Edit `src/`, then run `python3 tools/build.py`. The question format is in `tools/SCHEMA.md`.

## Good to know
- Unofficial and made by a student. It is not affiliated with or endorsed by Queen's University, the course staff or Capsim.
- The mock exams are written to the announced format. They are not past exams. Points per topic are estimates.
- It can contain mistakes: check anything important against your course material.
- Course material, cases and trademarks belong to their owners.
