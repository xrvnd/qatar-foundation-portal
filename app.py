import html
import logging
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps

from flask import Flask, current_app, jsonify, request, send_from_directory, session
from flask_bcrypt import Bcrypt
from flask_mail import Mail, Message
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy.exc import IntegrityError, SQLAlchemyError


db = SQLAlchemy()
bcrypt = Bcrypt()
mail = Mail()

ALLOWED_CATEGORIES = {
    "Technology",
    "Business",
    "Design",
    "Marketing",
    "Data Science",
    "Other",
}
EMAIL_REGEX = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")

_APP_ROOT = os.path.dirname(os.path.abspath(__file__))


def load_local_env_file():
    """Load .env from the app directory first (stable cwd), then fall back to process cwd."""
    candidates = [
        os.path.join(_APP_ROOT, ".env"),
        os.path.join(os.getcwd(), ".env"),
    ]
    env_path = next((p for p in candidates if os.path.isfile(p)), None)
    if not env_path:
        return

    try:
        with open(env_path, "r", encoding="utf-8") as env_file:
            for raw_line in env_file:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip()
                if (
                    len(value) >= 2
                    and ((value.startswith('"') and value.endswith('"')) or (value.startswith("'") and value.endswith("'")))
                ):
                    value = value[1:-1]
                os.environ.setdefault(key, value)
    except OSError:
        # Startup should continue even if local env file cannot be read.
        pass


load_local_env_file()


def normalize_database_url(database_url: str) -> str:
    """Resolve relative SQLite paths against app.py's directory so login/signup always hit the same DB."""
    if database_url.startswith("postgres://"):
        return database_url.replace("postgres://", "postgresql://", 1)
    if database_url.startswith("sqlite:///"):
        path = database_url[len("sqlite:///") :]
        if path.startswith("/"):
            abs_sqlite = path
        else:
            abs_sqlite = os.path.abspath(os.path.join(_APP_ROOT, path))
        return "sqlite:///" + abs_sqlite.replace("\\", "/")
    return database_url


def send_reset_email(to_email: str, reset_url: str) -> None:
    """Send password reset email via Flask-Mail; never raises."""
    print(f"DEBUG: Inside send_reset_email, to={to_email}", flush=True)
    try:
        safe_href = html.escape(reset_url, quote=True)
        msg = Message(
            subject="Reset your Qatar Foundation Admin Portal password",
            recipients=[to_email],
        )
        msg.body = (
            f"You requested a password reset.\n\n"
            f"Click the link below to reset your password. This link expires in 1 hour.\n\n"
            f"{reset_url}\n\n"
            f"If you did not request this, you can safely ignore this email."
        )
        msg.html = (
            "<!DOCTYPE html><html><body>"
            "<p>You requested a password reset.</p>"
            "<p>Click the link below to reset your password. "
            "This link expires in <strong>1 hour</strong>.</p>"
            f'<p><a href="{safe_href}">Reset Password</a></p>'
            "<p>If you did not request this, you can safely ignore this email.</p>"
            "</body></html>"
        )
        print(f"DEBUG: Calling mail.send()", flush=True)
        mail.send(msg)
        current_app.logger.info("Reset email sent to %s", to_email)
    except Exception as e:
        current_app.logger.error("Failed to send reset email to %s: %s", to_email, str(e))


class Admin(db.Model):
    __tablename__ = "admins"

    id = db.Column(db.Integer, primary_key=True)
    full_name = db.Column(db.String(255), nullable=False)
    email = db.Column(db.String(255), nullable=False, unique=True, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class PasswordResetToken(db.Model):
    __tablename__ = "password_reset_tokens"

    id = db.Column(db.Integer, primary_key=True)
    admin_id = db.Column(db.Integer, db.ForeignKey("admins.id"), nullable=False)
    token = db.Column(db.String(255), nullable=False, unique=True, index=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    used = db.Column(db.Boolean, nullable=False, default=False)

    admin = db.relationship("Admin", backref=db.backref("reset_tokens", lazy=True))


class Opportunity(db.Model):
    __tablename__ = "opportunities"

    id = db.Column(db.Integer, primary_key=True)
    admin_id = db.Column(db.Integer, db.ForeignKey("admins.id"), nullable=False, index=True)
    name = db.Column(db.String(255), nullable=False)
    category = db.Column(db.String(100), nullable=False)
    duration = db.Column(db.String(100), nullable=False)
    start_date = db.Column(db.Date, nullable=False)
    description = db.Column(db.Text, nullable=False)
    skills_to_gain = db.Column(db.Text, nullable=False)
    future_opportunities = db.Column(db.Text, nullable=False)
    max_applicants = db.Column(db.Integer, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    admin = db.relationship("Admin", backref=db.backref("opportunities", lazy=True))


def create_app() -> Flask:
    app = Flask(__name__)

    app.logger.setLevel(logging.INFO)
    if not app.logger.handlers:
        _handler = logging.StreamHandler()
        _handler.setLevel(logging.INFO)
        _handler.setFormatter(logging.Formatter("[%(asctime)s] %(levelname)s in %(module)s: %(message)s"))
        app.logger.addHandler(_handler)

    secret_key = os.getenv("SECRET_KEY")
    if not secret_key:
        secret_key = secrets.token_hex(32)
        warning_message = (
            "WARNING: SECRET_KEY not set. Using a temporary key — sessions will not "
            "persist across restarts. Set SECRET_KEY in your environment for production."
        )
        print(warning_message)
        app.logger.warning(warning_message)

    app.config["SECRET_KEY"] = secret_key
    database_url = os.getenv("DATABASE_URL", "sqlite:///admin_portal.db")
    database_url = normalize_database_url(database_url)
    app.config["SQLALCHEMY_DATABASE_URI"] = database_url
    if database_url.startswith("sqlite:"):
        print(f"Using SQLite: {database_url}")
    else:
        print("Using DATABASE_URL (non-SQLite).")
    app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    app.config["SESSION_COOKIE_HTTPONLY"] = True
    app.config["SESSION_COOKIE_SAMESITE"] = os.getenv("SESSION_COOKIE_SAMESITE", "Lax")
    app.config["SESSION_COOKIE_SECURE"] = os.getenv("SESSION_COOKIE_SECURE", "false").lower() == "true"
    remember_me_days = int(os.getenv("REMEMBER_ME_DAYS", "30"))
    app.config["REMEMBER_ME_DAYS"] = remember_me_days
    permanent_lifetime = timedelta(days=remember_me_days)
    app.config["PERMANENT_SESSION_LIFETIME"] = permanent_lifetime
    app.permanent_session_lifetime = permanent_lifetime

    app.config["MAIL_SERVER"] = os.getenv("MAIL_SERVER", "smtp.gmail.com")
    app.config["MAIL_PORT"] = int(os.getenv("MAIL_PORT", "587"))
    app.config["MAIL_USE_TLS"] = os.getenv("MAIL_USE_TLS", "true").lower() == "true"
    app.config["MAIL_USE_SSL"] = os.getenv("MAIL_USE_SSL", "false").lower() == "true"
    app.config["MAIL_USERNAME"] = os.getenv("MAIL_USERNAME")
    app.config["MAIL_PASSWORD"] = os.getenv("MAIL_PASSWORD")
    app.config["MAIL_DEFAULT_SENDER"] = os.getenv("MAIL_DEFAULT_SENDER", os.getenv("MAIL_USERNAME"))

    db.init_app(app)
    bcrypt.init_app(app)
    mail.init_app(app)

    with app.app_context():
        db.create_all()

    register_routes(app)

    app.logger.info("Session lifetime configured: %s days (permanent sessions when Remember Me is checked)", remember_me_days)
    print(f"Session lifetime configured: {remember_me_days} days (Remember Me); browser-session cookie when Remember Me is unchecked.")

    return app


def to_iso(dt_value):
    if dt_value is None:
        return None
    if dt_value.tzinfo is None:
        dt_value = dt_value.replace(tzinfo=timezone.utc)
    return dt_value.isoformat()


def serialize_admin(admin: Admin):
    return {
        "id": admin.id,
        "full_name": admin.full_name,
        "email": admin.email,
    }


def serialize_opportunity(opportunity: Opportunity):
    skills = [item.strip() for item in opportunity.skills_to_gain.split(",") if item.strip()]
    return {
        "id": opportunity.id,
        "admin_id": opportunity.admin_id,
        "name": opportunity.name,
        "category": opportunity.category,
        "duration": opportunity.duration,
        "start_date": opportunity.start_date.isoformat(),
        "description": opportunity.description,
        "skills_to_gain": skills,
        "future_opportunities": opportunity.future_opportunities,
        "max_applicants": opportunity.max_applicants,
        "created_at": to_iso(opportunity.created_at),
        "updated_at": to_iso(opportunity.updated_at),
    }


def get_json_payload():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return None
    return payload


def parse_start_date(date_value):
    try:
        return datetime.strptime(date_value, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


def parse_skills(skills_value):
    if isinstance(skills_value, list):
        cleaned = [str(item).strip() for item in skills_value if str(item).strip()]
        return cleaned
    if isinstance(skills_value, str):
        cleaned = [item.strip() for item in skills_value.split(",") if item.strip()]
        return cleaned
    return []


def to_utc(dt_value):
    if dt_value is None:
        return None
    if dt_value.tzinfo is None:
        return dt_value.replace(tzinfo=timezone.utc)
    return dt_value.astimezone(timezone.utc)


def parse_boolean(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"true", "1", "yes", "on"}
    if isinstance(value, (int, float)):
        return bool(value)
    return False


def commit_or_rollback():
    try:
        db.session.commit()
        return None
    except SQLAlchemyError as exc:
        db.session.rollback()
        return exc


def validate_opportunity_payload(payload):
    errors = {}

    name = str(payload.get("name", "")).strip()
    category = str(payload.get("category", "")).strip()
    duration = str(payload.get("duration", "")).strip()
    start_date_raw = payload.get("start_date")
    description = str(payload.get("description", "")).strip()
    future_opportunities = str(payload.get("future_opportunities", "")).strip()
    skills = parse_skills(payload.get("skills_to_gain"))
    max_applicants_raw = payload.get("max_applicants")

    if not name:
        errors["name"] = "Opportunity name is required."
    if not category:
        errors["category"] = "Category is required."
    elif category not in ALLOWED_CATEGORIES:
        errors["category"] = "Category is invalid."
    if not duration:
        errors["duration"] = "Duration is required."
    if not start_date_raw:
        errors["start_date"] = "Start date is required."
    start_date = parse_start_date(start_date_raw) if start_date_raw else None
    if start_date_raw and not start_date:
        errors["start_date"] = "Start date must be in YYYY-MM-DD format."
    if not description:
        errors["description"] = "Description is required."
    if not skills:
        errors["skills_to_gain"] = "At least one skill is required."
    if not future_opportunities:
        errors["future_opportunities"] = "Future opportunities are required."

    max_applicants = None
    if max_applicants_raw not in (None, ""):
        try:
            max_applicants = int(max_applicants_raw)
            if max_applicants < 0:
                raise ValueError
        except (TypeError, ValueError):
            errors["max_applicants"] = "Max applicants must be a non-negative integer."

    normalized = {
        "name": name,
        "category": category,
        "duration": duration,
        "start_date": start_date,
        "description": description,
        "skills_to_gain": ",".join(skills),
        "future_opportunities": future_opportunities,
        "max_applicants": max_applicants,
    }

    return errors, normalized


def login_required(handler):
    @wraps(handler)
    def wrapper(*args, **kwargs):
        admin_id = session.get("admin_id")
        if not admin_id:
            return jsonify({"error": "Authentication required."}), 401
        admin_exists = db.session.query(
            db.exists().where(Admin.id == admin_id)
        ).scalar()
        if not admin_exists:
            session.clear()
            return jsonify({"error": "Authentication required."}), 401
        return handler(*args, **kwargs)

    return wrapper


def register_routes(app: Flask):
    @app.get("/")
    def serve_admin_ui():
        return send_from_directory("sky", "admin.html")

    @app.get("/reset-password")
    def serve_reset_password_page():
        """Same SPA as login; JS reads ?token= from the query string."""
        return send_from_directory("sky", "admin.html")

    @app.get("/<path:asset_path>")
    def serve_ui_assets(asset_path):
        # Serve existing frontend assets from the sky directory.
        return send_from_directory("sky", asset_path)

    @app.errorhandler(SQLAlchemyError)
    def handle_database_error(error):
        db.session.rollback()
        app.logger.exception("Database error: %s", error)
        return jsonify({"error": "A database error occurred."}), 500

    @app.get("/api/health")
    def health():
        return jsonify({"status": "ok"}), 200

    @app.post("/api/auth/signup")
    def signup():
        payload = get_json_payload()
        if payload is None:
            return jsonify({"error": "Invalid JSON payload."}), 400

        full_name = str(payload.get("full_name", "")).strip()
        email = str(payload.get("email", "")).strip().lower()
        password = payload.get("password")
        confirm_password = payload.get("confirm_password")
        if isinstance(password, str):
            password = password.strip()
        if isinstance(confirm_password, str):
            confirm_password = confirm_password.strip()

        errors = {}
        if not full_name:
            errors["full_name"] = "Full name is required."
        if not email:
            errors["email"] = "Email is required."
        elif not EMAIL_REGEX.match(email):
            errors["email"] = "Email format is invalid."
        if not isinstance(password, str) or len(password) < 8:
            errors["password"] = "Password must be at least 8 characters."
        if confirm_password != password:
            errors["confirm_password"] = "Passwords do not match."

        if errors:
            return jsonify({"errors": errors}), 400

        existing = Admin.query.filter_by(email=email).first()
        if existing:
            return jsonify({"error": "An account with this email already exists."}), 409

        password_hash = bcrypt.generate_password_hash(password).decode("utf-8")
        admin = Admin(full_name=full_name, email=email, password_hash=password_hash)
        db.session.add(admin)
        commit_error = commit_or_rollback()
        if commit_error:
            if isinstance(commit_error, IntegrityError):
                return jsonify({"error": "An account with this email already exists."}), 409
            app.logger.exception("Failed to create admin account: %s", commit_error)
            return jsonify({"error": "Unable to create account right now."}), 500

        return jsonify({"message": "Account created successfully.", "admin": serialize_admin(admin)}), 201

    @app.post("/api/auth/login")
    def login():
        payload = get_json_payload()
        if payload is None:
            return jsonify({"error": "Invalid JSON payload."}), 400

        email = str(payload.get("email", "")).strip().lower()
        password = payload.get("password")
        if isinstance(password, str):
            password = password.strip()
        remember_me = parse_boolean(payload.get("remember_me", False))

        if not email or not isinstance(password, str) or not password:
            return jsonify({"error": "Email and password are required."}), 400

        admin = Admin.query.filter_by(email=email).first()
        if not admin or not bcrypt.check_password_hash(admin.password_hash, password):
            return jsonify({"error": "Invalid email or password."}), 401

        session.clear()
        session["admin_id"] = admin.id
        session.permanent = remember_me

        return jsonify({"message": "Login successful.", "admin": serialize_admin(admin)}), 200

    @app.post("/api/auth/logout")
    def logout():
        session.clear()
        return jsonify({"message": "Logged out successfully."}), 200

    @app.post("/api/auth/forgot-password")
    def forgot_password():
        payload = get_json_payload()
        if payload is None:
            return jsonify({"error": "Invalid JSON payload."}), 400

        email = str(payload.get("email", "")).strip().lower()
        if not email:
            return jsonify({"error": "Email is required."}), 400

        generic_message = "If an account exists with this email, a reset link has been sent."
        admin = Admin.query.filter_by(email=email).first()
        if admin:
            token_value = secrets.token_urlsafe(32)
            expires_at = datetime.now(timezone.utc) + timedelta(hours=1)
            token = PasswordResetToken(
                admin_id=admin.id,
                token=token_value,
                expires_at=expires_at,
                used=False,
            )
            db.session.add(token)
            commit_error = commit_or_rollback()
            if commit_error:
                app.logger.exception("Failed to create password reset token: %s", commit_error)
                return jsonify({"error": "Unable to process request right now."}), 500

            reset_base = os.getenv("RESET_PASSWORD_BASE_URL", "http://localhost:5000").rstrip("/")
            reset_url = f"{reset_base}/reset-password?token={token_value}"
            app.logger.info("PASSWORD RESET LINK for %s: %s", email, reset_url)
            print(f"DEBUG: Attempting to send email to {email} with URL {reset_url}", flush=True)
            send_reset_email(email, reset_url)

        return jsonify({"message": generic_message}), 200

    @app.post("/api/auth/reset-password")
    def reset_password():
        payload = get_json_payload()
        if payload is None:
            return jsonify({"error": "Invalid JSON payload."}), 400

        token_value = str(payload.get("token", "")).strip()
        new_password = payload.get("new_password")
        confirm_password = payload.get("confirm_password")
        if isinstance(new_password, str):
            new_password = new_password.strip()
        if isinstance(confirm_password, str):
            confirm_password = confirm_password.strip()

        if not token_value or not isinstance(new_password, str) or not isinstance(confirm_password, str):
            return jsonify({"error": "Token and password fields are required."}), 400
        if len(new_password) < 8:
            return jsonify({"error": "Password must be at least 8 characters."}), 400
        if new_password != confirm_password:
            return jsonify({"error": "Passwords do not match."}), 400

        token = PasswordResetToken.query.filter_by(token=token_value).first()
        now_utc = datetime.now(timezone.utc)
        if (
            not token
            or token.used
            or to_utc(token.expires_at) < now_utc
        ):
            return jsonify({"error": "This reset link is expired or invalid."}), 400

        admin = Admin.query.filter_by(id=token.admin_id).first()
        if not admin:
            return jsonify({"error": "This reset link is expired or invalid."}), 400

        admin.password_hash = bcrypt.generate_password_hash(new_password).decode("utf-8")
        token.used = True
        commit_error = commit_or_rollback()
        if commit_error:
            app.logger.exception("Failed to reset password: %s", commit_error)
            return jsonify({"error": "Unable to reset password right now."}), 500

        return jsonify({"message": "Password has been reset successfully."}), 200

    @app.get("/api/opportunities")
    @login_required
    def list_opportunities():
        admin_id = session.get("admin_id")
        opportunities = (
            Opportunity.query.filter_by(admin_id=admin_id)
            .order_by(Opportunity.created_at.desc())
            .all()
        )
        return jsonify([serialize_opportunity(item) for item in opportunities]), 200

    @app.post("/api/opportunities")
    @login_required
    def create_opportunity():
        payload = get_json_payload()
        if payload is None:
            return jsonify({"error": "Invalid JSON payload."}), 400

        errors, normalized = validate_opportunity_payload(payload)
        if errors:
            return jsonify({"errors": errors}), 400

        admin_id = session.get("admin_id")
        opportunity = Opportunity(
            admin_id=admin_id,
            name=normalized["name"],
            category=normalized["category"],
            duration=normalized["duration"],
            start_date=normalized["start_date"],
            description=normalized["description"],
            skills_to_gain=normalized["skills_to_gain"],
            future_opportunities=normalized["future_opportunities"],
            max_applicants=normalized["max_applicants"],
        )
        db.session.add(opportunity)
        commit_error = commit_or_rollback()
        if commit_error:
            app.logger.exception("Failed to create opportunity: %s", commit_error)
            return jsonify({"error": "Unable to create opportunity right now."}), 500
        return jsonify(serialize_opportunity(opportunity)), 201

    @app.get("/api/opportunities/<int:opportunity_id>")
    @login_required
    def get_opportunity(opportunity_id):
        admin_id = session.get("admin_id")
        opportunity = Opportunity.query.filter_by(id=opportunity_id, admin_id=admin_id).first()
        if not opportunity:
            return jsonify({"error": "Opportunity not found."}), 404
        return jsonify(serialize_opportunity(opportunity)), 200

    @app.put("/api/opportunities/<int:opportunity_id>")
    @login_required
    def update_opportunity(opportunity_id):
        admin_id = session.get("admin_id")

        opportunity = Opportunity.query.filter_by(id=opportunity_id, admin_id=admin_id).first()
        if not opportunity:
            exists = db.session.query(
                db.exists().where(Opportunity.id == opportunity_id)
            ).scalar()
            if exists:
                return jsonify({"error": "Forbidden."}), 403
            return jsonify({"error": "Opportunity not found."}), 404

        payload = get_json_payload()
        if payload is None:
            return jsonify({"error": "Invalid JSON payload."}), 400

        errors, normalized = validate_opportunity_payload(payload)
        if errors:
            return jsonify({"errors": errors}), 400

        opportunity.name = normalized["name"]
        opportunity.category = normalized["category"]
        opportunity.duration = normalized["duration"]
        opportunity.start_date = normalized["start_date"]
        opportunity.description = normalized["description"]
        opportunity.skills_to_gain = normalized["skills_to_gain"]
        opportunity.future_opportunities = normalized["future_opportunities"]
        opportunity.max_applicants = normalized["max_applicants"]
        opportunity.updated_at = datetime.now(timezone.utc)

        commit_error = commit_or_rollback()
        if commit_error:
            app.logger.exception("Failed to update opportunity %s: %s", opportunity_id, commit_error)
            return jsonify({"error": "Unable to update opportunity right now."}), 500
        return jsonify(serialize_opportunity(opportunity)), 200

    @app.delete("/api/opportunities/<int:opportunity_id>")
    @login_required
    def delete_opportunity(opportunity_id):
        admin_id = session.get("admin_id")
        opportunity = Opportunity.query.filter_by(id=opportunity_id, admin_id=admin_id).first()
        if not opportunity:
            exists = db.session.query(
                db.exists().where(Opportunity.id == opportunity_id)
            ).scalar()
            if exists:
                return jsonify({"error": "Forbidden."}), 403
            return jsonify({"error": "Opportunity not found."}), 404

        db.session.delete(opportunity)
        commit_error = commit_or_rollback()
        if commit_error:
            app.logger.exception("Failed to delete opportunity %s: %s", opportunity_id, commit_error)
            return jsonify({"error": "Unable to delete opportunity right now."}), 500
        return jsonify({"message": "Opportunity deleted successfully.", "id": opportunity_id}), 200


app = create_app()


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.getenv("PORT", "5000")),
        debug=os.getenv("FLASK_DEBUG", "false").lower() == "true",
        load_dotenv=False,
    )
