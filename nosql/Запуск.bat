@echo off
chcp 65001 > nul
title MongoDB Control Launcher

echo ===================================================
echo   MongoControl - Панель Керування MongoDB
echo ===================================================
echo.

python --version > nul 2>&1
if %errorlevel% equ 0 goto python_ok
echo [ПОМИЛКА] Python не знайдено на вашому комп'ютері!
echo Будь ласка, встановіть Python та додайте його до PATH.
pause
exit /b

:python_ok
if not exist ".venv" goto create_venv
if not exist ".venv\Lib\site-packageslask" goto install_deps
goto venv_ok

:create_venv
echo [ІНФО] Віртуальне оточення (.venv) не знайдено. Створюємо його...
python -m venv .venv
if %errorlevel% equ 0 goto install_deps
echo [ПОМИЛКА] Не вдалося створити віртуальне оточення .venv!
pause
exit /b

:install_deps
echo [ІНФО] Встановлюємо залежності з requirements.txt...
call .venv\Scripts\python -m pip install --upgrade pip
call .venv\Scripts\python -m pip install -r requirements.txt
if %errorlevel% equ 0 goto deps_ok
echo [ПОМИЛКА] Помилка встановлення залежностей!
pause
exit /b

:deps_ok
echo [ІНФО] Всі залежності успішно встановлено.
echo.

:venv_ok
echo [ІНФО] Запуск вебсервера...
echo ***************************************************
echo   Для зупинки сервера закрийте це вікно
echo   або натисніть комбінацію клавіш CTRL + C.
echo ***************************************************
echo.

.venv\Scripts\python main.py

if %errorlevel% equ 0 goto end
echo.
echo [УВАГА] Вебсервер завершив роботу з кодом помилки: %errorlevel%
pause

:end
