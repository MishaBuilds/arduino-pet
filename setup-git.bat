@echo off
git --version >nul 2>&1
if errorlevel 1 (
  echo Git not found. Install Git from https://git-scm.com/ then re-run this script.
  pause
  exit /b 1
)
git init
git branch -M main
git add .
git commit -m "feat: complete arduino-pet with i18n, themes, face editor and github pages"
echo.
echo Done. Next: create a repo on GitHub, add it as origin, and push:
echo   git remote add origin https://github.com/<username>/arduino-pet.git
echo   git push -u origin main
