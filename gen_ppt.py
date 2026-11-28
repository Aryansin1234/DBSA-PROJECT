"""Generate MediTrack PPTX presentation (python-pptx 1.x)."""
from __future__ import annotations

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

# ── Palette ──────────────────────────────────────────────────────────────────
NAV_DARK   = RGBColor(0x0F, 0x2C, 0x4C)   # #0f2c4c  deep navy
NAV_MID    = RGBColor(0x1A, 0x3D, 0x5C)   # #1a3d5c  medium navy
GREEN      = RGBColor(0x2F, 0xA2, 0x7A)   # #2fa27a  accent green
WHITE      = RGBColor(0xFF, 0xFF, 0xFF)
SLATE      = RGBColor(0xE2, 0xE8, 0xF0)   # #e2e8f0
AMBER      = RGBColor(0xF5, 0x9E, 0x0B)   # #f59e0b
RED        = RGBColor(0xEF, 0x44, 0x44)   # #ef4444
GRAY       = RGBColor(0x64, 0x74, 0x8B)   # #64748b
CODE_GREEN = RGBColor(0x5D, 0xCE, 0xA8)   # #5dcea8
PURPLE     = RGBColor(0x7C, 0x3A, 0xED)   # #7c3aed
BLUE_MID   = RGBColor(0x1D, 0x6A, 0xBF)   # for card accents

SLIDE_W = Inches(13.33)
SLIDE_H = Inches(7.5)


def new_prs() -> Presentation:
    prs = Presentation()
    prs.slide_width  = SLIDE_W
    prs.slide_height = SLIDE_H
    return prs


def blank_slide(prs: Presentation):
    blank_layout = prs.slide_layouts[6]  # completely blank
    return prs.slides.add_slide(blank_layout)


# ── Low-level drawing helpers ─────────────────────────────────────────────────

def bg(slide, color=NAV_DARK):
    """Fill slide background."""
    from pptx.oxml.ns import qn
    import lxml.etree as etree
    bg_elem = slide.background
    fill = bg_elem.fill
    fill.solid()
    fill.fore_color.rgb = color


def rect(slide, l, t, w, h, fill_color=NAV_MID, line_color=None, line_w_pt=0):
    """Add a filled rectangle shape."""
    from pptx.util import Pt as _Pt
    shp = slide.shapes.add_shape(1, l, t, w, h)  # MSO_SHAPE_TYPE.RECTANGLE = 1
    shp.fill.solid()
    shp.fill.fore_color.rgb = fill_color
    if line_color:
        shp.line.color.rgb = line_color
        shp.line.width = _Pt(line_w_pt)
    else:
        shp.line.fill.background()
    return shp


def accent_line(slide, t_offset=Inches(1.0)):
    """Thin green horizontal rule under a title."""
    r = rect(slide, Inches(0.4), t_offset, Inches(12.5), Pt(2.5), fill_color=GREEN)
    return r


def txt(slide, text, l, t, w, h,
        size=20, bold=False, color=WHITE, align=PP_ALIGN.LEFT,
        italic=False, font_name="Calibri", wrap=True):
    """Add a text box."""
    txb = slide.shapes.add_textbox(l, t, w, h)
    tf  = txb.text_frame
    tf.word_wrap = wrap
    p   = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.size  = Pt(size)
    run.font.bold  = bold
    run.font.italic = italic
    run.font.color.rgb = color
    run.font.name  = font_name
    return txb


def title_block(slide, title: str, subtitle: str = ""):
    """Standard title + green underline at the top of a content slide."""
    txt(slide, title, Inches(0.4), Inches(0.18), Inches(12.5), Inches(0.7),
        size=32, bold=True, color=WHITE)
    accent_line(slide, Inches(0.9))
    if subtitle:
        txt(slide, subtitle, Inches(0.4), Inches(0.95), Inches(12.5), Inches(0.4),
            size=16, color=SLATE)


def card(slide, l, t, w, h, fill=NAV_MID, border_color=GREEN, border_w=1.5):
    """Draw a card rectangle with a coloured left-border line."""
    rect(slide, l, t, w, h, fill_color=fill)
    rect(slide, l, t, Pt(4), h, fill_color=border_color)


def bullet_lines(slide, lines: list[tuple[str,str]], l, t, w, h,
                 size=15, indent=0.22):
    """
    lines: list of (bullet_char, text)
    """
    txb = slide.shapes.add_textbox(l, t, w, h)
    tf  = txb.text_frame
    tf.word_wrap = True
    first = True
    for sym, line in lines:
        p = tf.paragraphs[0] if first else tf.add_paragraph()
        first = False
        p.alignment = PP_ALIGN.LEFT
        # symbol run
        r1 = p.add_run()
        r1.text = sym + "  "
        r1.font.size  = Pt(size)
        r1.font.color.rgb = GREEN if sym in ("✓","▶","→","•") else (RED if sym == "✗" else AMBER)
        r1.font.name  = "Segoe UI Symbol"
        # text run
        r2 = p.add_run()
        r2.text = line
        r2.font.size  = Pt(size)
        r2.font.color.rgb = SLATE
        r2.font.name  = "Calibri"


def code_box(slide, code: str, l, t, w, h, size=11):
    """Monospace code snippet on dark surface."""
    rect(slide, l, t, w, h, fill_color=RGBColor(0x0A, 0x1E, 0x36))
    txt(slide, code, l + Inches(0.12), t + Inches(0.1), w - Inches(0.2), h - Inches(0.1),
        size=size, color=CODE_GREEN, font_name="Courier New")


def pill(slide, label: str, l, t, fill=GREEN, text_color=WHITE, size=11):
    """Small pill/badge chip."""
    w = Inches(0.18 * len(label) + 0.3)
    h = Inches(0.3)
    shp = slide.shapes.add_shape(
        9,  # ROUNDED_RECTANGLE
        l, t, w, h
    )
    shp.fill.solid()
    shp.fill.fore_color.rgb = fill
    shp.line.fill.background()
    tf = shp.text_frame
    tf.paragraphs[0].alignment = PP_ALIGN.CENTER
    run = tf.paragraphs[0].add_run()
    run.text = label
    run.font.size  = Pt(size)
    run.font.bold  = True
    run.font.color.rgb = text_color
    run.font.name  = "Calibri"
    return w


# ── SLIDE BUILDERS ────────────────────────────────────────────────────────────

def slide_title(prs):
    """Slide 1 — Title."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)

    # ECG-like green decorative bar at bottom
    rect(s, 0, Inches(6.8), SLIDE_W, Inches(0.7), fill_color=RGBColor(0x0A, 0x22, 0x38))
    rect(s, 0, Inches(6.78), SLIDE_W, Pt(3), fill_color=GREEN)

    # Green icon square
    shp = s.shapes.add_shape(9, Inches(0.5), Inches(0.5), Inches(0.9), Inches(0.9))
    shp.fill.solid(); shp.fill.fore_color.rgb = GREEN
    shp.line.fill.background()
    txt(s, "🏥", Inches(0.52), Inches(0.52), Inches(0.85), Inches(0.85),
        size=28, align=PP_ALIGN.CENTER)

    # Main title
    txt(s, "MediTrack", Inches(0.5), Inches(1.6), Inches(12), Inches(1.4),
        size=72, bold=True, color=WHITE, align=PP_ALIGN.CENTER)

    # Subtitle
    txt(s, "Smart Patient & Clinical Record Management System",
        Inches(0.5), Inches(3.1), Inches(12), Inches(0.6),
        size=24, color=SLATE, align=PP_ALIGN.CENTER)

    # Green divider
    rect(s, Inches(4), Inches(3.9), Inches(5.33), Pt(2), fill_color=GREEN)

    # Course info
    txt(s, "BITS Pilani WILP  ·  SESAP ZC337  ·  Database Systems & Applications",
        Inches(0.5), Inches(4.1), Inches(12), Inches(0.5),
        size=15, color=GRAY, align=PP_ALIGN.CENTER)

    # Tech stack pills
    pills = [("PostgreSQL 16", GREEN), ("FastAPI", NAV_MID), ("React 18", NAV_MID),
             ("JWT + bcrypt", NAV_MID), ("Docker Compose", NAV_MID)]
    x = Inches(2.0)
    for label, fill in pills:
        w = pill(s, label, x, Inches(5.1), fill=fill)
        x += w + Inches(0.2)


def slide_problem(prs):
    """Slide 2 — Problem → Solution."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)
    title_block(s, "The Problem → MediTrack Fixes It",
                "Paper-based clinics vs a production-grade relational system")

    # Left card — Problem
    rect(s, Inches(0.4), Inches(1.3), Inches(5.9), Inches(5.5),
         fill_color=RGBColor(0x2A, 0x14, 0x14))
    rect(s, Inches(0.4), Inches(1.3), Pt(4), Inches(5.5), fill_color=RED)
    txt(s, "✗  Paper-Based Clinic Today", Inches(0.6), Inches(1.4), Inches(5.5), Inches(0.45),
        size=16, bold=True, color=RED)

    left_bullets = [
        ("✗", "Patient re-entered in every register"),
        ("✗", "Prescriptions with no audit trail"),
        ("✗", "Doctors double-booked at same time"),
        ("✗", "Abnormal lab results go unnoticed"),
        ("✗", "Anyone can access any record"),
        ("✗", "No clinical timeline per patient"),
    ]
    bullet_lines(s, left_bullets, Inches(0.6), Inches(1.95), Inches(5.5), Inches(4.5), size=15)

    # Arrow
    txt(s, "→", Inches(6.4), Inches(3.8), Inches(0.6), Inches(0.6),
        size=36, bold=True, color=GREEN, align=PP_ALIGN.CENTER)

    # Right card — Solution
    rect(s, Inches(7.1), Inches(1.3), Inches(5.8), Inches(5.5),
         fill_color=RGBColor(0x0C, 0x24, 0x1C))
    rect(s, Inches(7.1), Inches(1.3), Pt(4), Inches(5.5), fill_color=GREEN)
    txt(s, "✓  MediTrack Fixes It", Inches(7.3), Inches(1.4), Inches(5.5), Inches(0.45),
        size=16, bold=True, color=GREEN)

    right_bullets = [
        ("✓", "Single FK-linked patient record"),
        ("✓", "PostgreSQL trigger captures every change"),
        ("✓", "Conflict trigger + SELECT FOR UPDATE lock"),
        ("✓", "Auto-flag: NORMAL / LOW / HIGH / CRITICAL"),
        ("✓", "5 roles, least-privilege RBAC"),
        ("✓", "360° patient timeline with one API call"),
    ]
    bullet_lines(s, right_bullets, Inches(7.3), Inches(1.95), Inches(5.5), Inches(4.5), size=15)


def slide_architecture(prs):
    """Slide 3 — Architecture."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)
    title_block(s, "System Architecture", "Full-stack · containerised · role-aware")

    # Three boxes — React, FastAPI, PostgreSQL
    boxes = [
        ("React 18 + TypeScript", "Vite · TanStack Query\nZustand · Recharts\nFramer Motion · GSAP\nJWT interceptor",
         Inches(0.4), GREEN),
        ("FastAPI + SQLAlchemy 2.0", "Python 3.11 · Pydantic v2\nJWT + bcrypt auth\n14 routers · require_role()\nSimulation Engine thread",
         Inches(4.6), AMBER),
        ("PostgreSQL 16 + Redis 7", "15 tables · 6 ENUMs\nTriggers · Views · Indexes\nStored procedures · RBAC\nAudit log (JSONB)",
         Inches(8.8), BLUE_MID),
    ]
    for title_b, body, left, color in boxes:
        rect(s, left, Inches(1.3), Inches(4.0), Inches(4.6), fill_color=NAV_MID)
        rect(s, left, Inches(1.3), Inches(4.0), Pt(4), fill_color=color)
        txt(s, title_b, left + Inches(0.15), Inches(1.42), Inches(3.7), Inches(0.5),
            size=15, bold=True, color=WHITE)
        rect(s, left + Inches(0.1), Inches(1.95), Inches(3.8), Pt(1), fill_color=color)
        txt(s, body, left + Inches(0.15), Inches(2.05), Inches(3.7), Inches(3.6),
            size=13, color=SLATE)

    # Arrows between boxes
    for ax in [Inches(4.42), Inches(8.62)]:
        txt(s, "→", ax, Inches(3.3), Inches(0.4), Inches(0.5),
            size=28, bold=True, color=GREEN, align=PP_ALIGN.CENTER)

    # Flow label
    txt(s, "HTTP REST  /api/v1/*", Inches(4.3), Inches(2.95), Inches(0.75), Inches(0.9),
        size=9, color=GRAY, align=PP_ALIGN.CENTER)
    txt(s, "SQLAlchemy ORM + raw SQL", Inches(8.5), Inches(2.95), Inches(0.75), Inches(0.9),
        size=9, color=GRAY, align=PP_ALIGN.CENTER)

    # Bottom badge row
    badges = [("Docker Compose", GREEN), ("JWT Auth", AMBER),
              ("Role Guards x3", RGBColor(0x7C,0x3A,0xED)), ("Live Simulation", BLUE_MID)]
    bx = Inches(1.0)
    for label, fill in badges:
        w = pill(s, label, bx, Inches(6.3), fill=fill)
        bx += w + Inches(0.5)


def slide_data_model(prs):
    """Slide 4 — Data Model."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)
    title_block(s, "Data Model", "17 tables · UUID PKs · 6 ENUMs · 5 CHECK constraints · BCNF")

    # Left — table chips (3 columns)
    tables = [
        "person", "patient", "department",
        "healthcare_professional", "appointment", "diagnosis",
        "diagnosis_code", "prescription", "prescription_item",
        "medicine", "medicine_category", "lab_test",
        "lab_investigation", "lab_result", "clinical_record",
        "referral", "audit_log",
    ]
    tx, ty = Inches(0.4), Inches(1.3)
    col_w = Inches(2.5)
    for i, tbl in enumerate(tables):
        col = i % 3
        row = i // 3
        cx = tx + col * col_w
        cy = ty + row * Inches(0.46)
        rect(s, cx, cy, col_w - Inches(0.1), Inches(0.36), fill_color=NAV_MID)
        rect(s, cx, cy, Pt(3), Inches(0.36), fill_color=GREEN)
        txt(s, tbl, cx + Inches(0.12), cy + Inches(0.04), col_w - Inches(0.25), Inches(0.3),
            size=12, color=SLATE, font_name="Courier New")

    # Right — design decisions
    right_x = Inches(8.1)
    decisions = [
        (GREEN,  "UUID PKs", "No enumeration attacks · no auto-increment gaps"),
        (AMBER,  "ISA Hierarchy", "person → patient / healthcare_professional"),
        (BLUE_MID, "Weak Entity", "prescription_item: composite PK (rx_id, med_id)"),
        (PURPLE, "BCNF", "All critical tables normalised beyond 3NF"),
    ]
    dy = Inches(1.3)
    for color, heading, body in decisions:
        rect(s, right_x, dy, Inches(4.8), Inches(1.0), fill_color=NAV_MID)
        rect(s, right_x, dy, Pt(4), Inches(1.0), fill_color=color)
        txt(s, heading, right_x + Inches(0.18), dy + Inches(0.06), Inches(4.5), Inches(0.35),
            size=14, bold=True, color=WHITE)
        txt(s, body, right_x + Inches(0.18), dy + Inches(0.46), Inches(4.5), Inches(0.45),
            size=12, color=SLATE)
        dy += Inches(1.1)

    # CHECK constraint pills
    checks = ["DOB < today", "end > start", "value ≥ 0", "stock ≥ 0", "duration > 0"]
    cx2 = Inches(0.4)
    for c in checks:
        w = pill(s, c, cx2, Inches(6.95), fill=AMBER, text_color=NAV_DARK)
        cx2 += w + Inches(0.18)


def slide_db_layer(prs):
    """Slide 5 — DB Layer: Triggers / Functions / Views / Indexes."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)
    title_block(s, "Database Layer", "Applied at every startup · idempotent · all inside PostgreSQL")

    # 2×2 quadrant cards
    quads = [
        # (title, color, bullets, left, top)
        ("⚡  TRIGGERS", AMBER, [
            "trg_write_audit → JSONB old/new on 7 tables",
            "trg_appointment_conflict → RAISE on overlap",
            "trg_set_updated_at → auto-timestamp 7 tables",
            "trg_decrement_stock → OUT_OF_STOCK guard",
        ], Inches(0.4), Inches(1.3)),
        ("ƒ  FUNCTIONS", GREEN, [
            "fn_calculate_age(dob) → INT  [IMMUTABLE]",
            "fn_flag_lab_result(test_id, val) → enum",
            "  NORMAL / LOW / HIGH / CRITICAL",
            "  val < ref_low×0.5 → CRITICAL",
        ], Inches(6.8), Inches(1.3)),
        ("👁  VIEWS", BLUE_MID, [
            "vw_patient_summary — demographics + stats",
            "vw_doctor_schedule_today — today's slots",
            "vw_pending_lab_results — unresulted tests",
            "vw_audit_recent — last 100 changes",
        ], Inches(0.4), Inches(4.1)),
        ("📊  INDEXES (15)", PURPLE, [
            "FK B-trees — all foreign keys covered",
            "Composite: (doctor_id, start_time)",
            "Partial: WHERE status='SCHEDULED'",
            "GIN: audit_log JSONB (new_data)",
        ], Inches(6.8), Inches(4.1)),
    ]

    for title_q, color, bullets, ql, qt in quads:
        rect(s, ql, qt, Inches(6.0), Inches(2.6), fill_color=NAV_MID)
        rect(s, ql, qt, Inches(6.0), Pt(3), fill_color=color)
        txt(s, title_q, ql + Inches(0.15), qt + Inches(0.1), Inches(5.7), Inches(0.4),
            size=15, bold=True, color=color)
        for i, b in enumerate(bullets):
            txt(s, "·  " + b, ql + Inches(0.15), qt + Inches(0.55) + i * Inches(0.46),
                Inches(5.7), Inches(0.44), size=12.5, color=SLATE)


def slide_advanced_sql(prs):
    """Slide 6 — Advanced SQL Showcase."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)
    title_block(s, "Advanced SQL Showcase", "Live in the SQL Insights panel · Admin only")

    snippets = [
        ("WINDOW FUNCTION", GREEN,
         "RANK() OVER\n  (PARTITION BY dept\n   ORDER BY visits DESC)",
         "Top patients ranked\nby visit count per dept"),
        ("CTE", AMBER,
         "WITH daily AS (\n  SELECT date_trunc('day',\n    start_time), COUNT(*)\n  FROM appointment\n  GROUP BY 1\n)",
         "Daily volume &\ncompletion rate"),
        ("RECURSIVE CTE", BLUE_MID,
         "WITH RECURSIVE chain AS (\n  SELECT from_doctor_id, 1\n  UNION ALL\n  SELECT r.to_doctor_id,\n    c.depth+1\n  FROM referral r\n  JOIN chain c …\n) depth ≤ 8",
         "Doctor referral\nchain traversal"),
        ("LATERAL JOIN", PURPLE,
         "LEFT JOIN LATERAL (\n  SELECT value, flag\n  FROM lab_result\n  ORDER BY recorded_at\n    DESC LIMIT 1\n) latest ON true",
         "Latest result per\ntest type per patient"),
    ]

    card_w = Inches(3.1)
    for i, (label, color, code, desc) in enumerate(snippets):
        col = i % 2
        row = i // 2
        cl = Inches(0.4) + col * Inches(6.5)
        ct = Inches(1.3) + row * Inches(2.9)
        rect(s, cl, ct, card_w * 1.3, Inches(2.65), fill_color=NAV_MID)
        rect(s, cl, ct, card_w * 1.3, Pt(3.5), fill_color=color)
        txt(s, label, cl + Inches(0.15), ct + Inches(0.1), card_w * 1.3, Inches(0.35),
            size=12, bold=True, color=color)
        code_box(s, code, cl + Inches(0.15), ct + Inches(0.5), card_w * 0.95, Inches(1.5))
        txt(s, desc, cl + Inches(3.3), ct + Inches(0.9), Inches(2.9), Inches(0.9),
            size=12, color=SLATE)

    txt(s, "All queries have EXPLAIN ANALYZE output captured and displayed in the UI",
        Inches(0.4), Inches(7.05), Inches(12.5), Inches(0.35),
        size=12, color=GRAY, align=PP_ALIGN.CENTER, italic=True)


def slide_rbac(prs):
    """Slide 7 — RBAC."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)
    title_block(s, "Role-Based Access Control",
                "5 roles · enforced at 3 layers: PostgreSQL → FastAPI → React")

    # Table header
    cols  = ["Action", "ADMIN", "DOCTOR", "NURSE", "LAB TECH", "RECEPT."]
    col_w = [Inches(2.6), Inches(1.4), Inches(1.55), Inches(1.4), Inches(1.55), Inches(1.55)]
    tx = Inches(0.3)
    ty = Inches(1.3)
    rh = Inches(0.42)

    # Header row
    x = tx
    for i, (c, w) in enumerate(zip(cols, col_w)):
        rect(s, x, ty, w - Pt(2), rh, fill_color=GREEN if i == 0 else GREEN)
        txt(s, c, x + Inches(0.06), ty + Inches(0.08), w - Inches(0.1), rh - Inches(0.08),
            size=12, bold=True, color=NAV_DARK, align=PP_ALIGN.CENTER if i else PP_ALIGN.LEFT)
        x += w

    rows = [
        ("Register Patient",   "✅", "—",    "—",   "—",    "✅"),
        ("View Patients",      "✅", "Own",   "✅",   "List", "List"),
        ("Patient 360° Detail","✅", "Own",   "✅",   "Labs", "—"),
        ("Book Appointment",   "✅", "✅",    "—",   "—",    "✅"),
        ("Diagnose",           "✅", "✅",    "—",   "—",    "—"),
        ("Prescribe",          "✅", "✅",    "—",   "—",    "—"),
        ("Order Lab Test",     "✅", "✅",    "—",   "—",    "—"),
        ("Enter Lab Result",   "✅", "—",    "—",   "✅",   "—"),
        ("SQL Insights / Audit","✅","—",    "—",   "—",    "—"),
    ]

    for ri, row in enumerate(rows):
        fill = NAV_MID if ri % 2 == 0 else NAV_DARK
        y = ty + (ri + 1) * rh
        x = tx
        for i, (cell, cw) in enumerate(zip(row, col_w)):
            rect(s, x, y, cw - Pt(2), rh, fill_color=fill)
            cell_color = (GREEN if cell == "✅"
                          else (RED if cell == "—"
                                else (AMBER if cell not in ("ADMIN","DOCTOR","NURSE","LAB TECH","RECEPT.") else WHITE)))
            txt(s, cell, x + Inches(0.06), y + Inches(0.1), cw - Inches(0.1), rh - Inches(0.1),
                size=12, color=cell_color,
                align=PP_ALIGN.LEFT if i == 0 else PP_ALIGN.CENTER)
            x += cw

    # 3-layer enforcement
    layers = ["PostgreSQL DB roles", "FastAPI require_role()", "React RoleRoute guard"]
    bx = Inches(1.0)
    for layer in layers:
        w = pill(s, layer, bx, Inches(6.95), fill=NAV_MID)
        bx += w + Inches(0.3)
        if layer != layers[-1]:
            txt(s, "→", bx - Inches(0.1), Inches(6.9), Inches(0.4), Inches(0.4),
                size=16, color=GREEN, bold=True)
            bx += Inches(0.1)


def slide_transactions(prs):
    """Slide 8 — Transactions & Security."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)
    title_block(s, "Transactions, Locking & Concurrency",
                "ACID prescriptions · SELECT FOR UPDATE · optimistic locking")

    # Left — ACID prescription transaction
    rect(s, Inches(0.4), Inches(1.3), Inches(6.0), Inches(5.5), fill_color=NAV_MID)
    rect(s, Inches(0.4), Inches(1.3), Pt(4), Inches(5.5), fill_color=GREEN)
    txt(s, "ACID Transaction: Prescribe Medicine", Inches(0.6), Inches(1.4), Inches(5.7), Inches(0.45),
        size=15, bold=True, color=GREEN)

    steps = [
        ("1", "INSERT prescription → flush for ID"),
        ("2", "SELECT medicine FOR UPDATE   ← row lock"),
        ("3", "Validate stock_count > 0"),
        ("4", "stock_count  -= 1"),
        ("5", "INSERT prescription_item"),
        ("✓", "Single db.commit()  — all or nothing"),
    ]
    for i, (num, step) in enumerate(steps):
        y = Inches(2.0) + i * Inches(0.52)
        fill = GREEN if num == "✓" else NAV_DARK
        rect(s, Inches(0.65), y, Inches(0.38), Inches(0.38), fill_color=fill)
        txt(s, num, Inches(0.65), y, Inches(0.38), Inches(0.38),
            size=12, bold=True, color=NAV_DARK if num == "✓" else AMBER,
            align=PP_ALIGN.CENTER)
        txt(s, step, Inches(1.1), y + Inches(0.04), Inches(5.0), Inches(0.38),
            size=13, color=SLATE, font_name="Courier New")

    pills_acid = [("Atomicity", GREEN), ("Consistency", GREEN),
                  ("Isolation", GREEN), ("Durability", GREEN)]
    bx = Inches(0.6)
    for label, fill in pills_acid:
        w = pill(s, label, bx, Inches(6.6), fill=fill, text_color=NAV_DARK, size=10)
        bx += w + Inches(0.15)

    # Right — optimistic locking
    rect(s, Inches(6.8), Inches(1.3), Inches(6.1), Inches(5.5), fill_color=NAV_MID)
    rect(s, Inches(6.8), Inches(1.3), Pt(4), Inches(5.5), fill_color=AMBER)
    txt(s, "Optimistic Locking: SOAP Clinical Notes", Inches(7.0), Inches(1.4), Inches(5.8), Inches(0.45),
        size=15, bold=True, color=AMBER)

    flow = [
        ("Client reads note",    "→  { version: 3 }"),
        ("Client submits save",  "→  sends version: 3"),
        ("Server checks",        "body.version == record.version?"),
        ("✅  Match",            "→  save · version → 4"),
        ("✗   Mismatch",         "→  409 Conflict returned"),
    ]
    for i, (label, detail) in enumerate(flow):
        y = Inches(2.0) + i * Inches(0.65)
        col = GREEN if "✅" in label else (RED if "✗" in label else SLATE)
        txt(s, label, Inches(7.1), y, Inches(2.4), Inches(0.55), size=13, color=col, bold=("✅" in label or "✗" in label))
        txt(s, detail, Inches(9.6), y, Inches(3.0), Inches(0.55), size=12, color=SLATE, font_name="Courier New")

    pill(s, "Concurrent edit detection without DB locks", Inches(7.0), Inches(6.6),
         fill=AMBER, text_color=NAV_DARK, size=10)


def slide_stored_procedure(prs):
    """Slide 9 — sp_complete_encounter."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)
    title_block(s, "Stored Procedure: sp_complete_encounter",
                "6 steps · 1 transaction · called via POST /records/complete")

    # Flow steps
    steps = [
        (GREEN,   "LOCK",      "SELECT … FOR UPDATE on appointment row"),
        (AMBER,   "VALIDATE",  "Status must be IN_PROGRESS · else RAISE EXCEPTION"),
        (BLUE_MID,"SOAP",      "INSERT or UPDATE clinical_record · version += 1"),
        (PURPLE,  "DIAGNOSE",  "Optional: INSERT diagnosis with ICD-10 code"),
        (RED,     "STOCK",     "SELECT medicine FOR UPDATE · stock_count -= 1"),
        (GREEN,   "COMPLETE",  "UPDATE appointment SET status = 'COMPLETED'"),
    ]

    step_w = Inches(2.0)
    for i, (color, label, detail) in enumerate(steps):
        sl = Inches(0.4) + i * Inches(2.14)
        st = Inches(1.4)

        # Circle / badge
        circ = s.shapes.add_shape(9, sl, st, Inches(0.5), Inches(0.5))
        circ.fill.solid(); circ.fill.fore_color.rgb = color
        circ.line.fill.background()
        tf = circ.text_frame
        tf.paragraphs[0].alignment = PP_ALIGN.CENTER
        r = tf.paragraphs[0].add_run()
        r.text = str(i + 1)
        r.font.size = Pt(14); r.font.bold = True; r.font.color.rgb = NAV_DARK

        # Arrow between steps
        if i < len(steps) - 1:
            txt(s, "→", sl + Inches(1.65), Inches(1.5), Inches(0.5), Inches(0.4),
                size=20, color=GREEN, bold=True, align=PP_ALIGN.CENTER)

        # Card
        rect(s, sl, Inches(2.1), Inches(2.0), Inches(3.5), fill_color=NAV_MID)
        rect(s, sl, Inches(2.1), Inches(2.0), Pt(3), fill_color=color)
        txt(s, label, sl + Inches(0.1), Inches(2.18), Inches(1.85), Inches(0.4),
            size=14, bold=True, color=color)
        txt(s, detail, sl + Inches(0.1), Inches(2.65), Inches(1.85), Inches(2.7),
            size=11.5, color=SLATE)

    # SQL snippet
    code_box(s,
             "CALL sp_complete_encounter(\n"
             "  p_appointment_id := :appt,\n"
             "  p_subjective := 'Fatigue',\n"
             "  p_icd10_code := 'J06.9',\n"
             "  p_medicine_id := :med_id,\n"
             "  p_dosage := '500mg',\n"
             "  p_duration_days := 7\n"
             ");",
             Inches(0.4), Inches(5.75), Inches(6.3), Inches(1.55), size=11)

    txt(s, "One CALL replaces 5 separate API round-trips · rollback on any failure",
        Inches(6.9), Inches(5.9), Inches(6.0), Inches(1.3),
        size=13, color=SLATE)


def slide_timeline(prs):
    """Slide 10 — Timeline & What's Next."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)
    title_block(s, "Build Timeline & Term 2 Roadmap", "3 weeks → production-grade DB system")

    # Timeline bar
    rect(s, Inches(0.6), Inches(2.6), Inches(12.1), Pt(3), fill_color=GREEN)

    phases = [
        (Inches(0.6),  GREEN,   "WEEK 1  (Sep 1–11)",
         ["Docker + PostgreSQL 16", "15-table schema + ENUMs", "JWT auth + bcrypt", "All triggers & views", "15 indexes"]),
        (Inches(4.65), AMBER,   "WEEK 2  (Sep 12–20)",
         ["FastAPI 14 routers", "React 18 all pages", "SQL Insights panel", "SOAP optimistic lock", "Simulation engine"]),
        (Inches(8.7),  BLUE_MID,"WEEK 3  (Sep 21–27)",
         ["3-layer RBAC", "Doctor full workflow", "Lab tech queue", "97 ICD-10 codes", "sp_complete_encounter"]),
    ]

    for pl, color, week, bullets in phases:
        # Circle node on timeline
        circ = s.shapes.add_shape(9, pl, Inches(2.42), Inches(0.36), Inches(0.36))
        circ.fill.solid(); circ.fill.fore_color.rgb = color
        circ.line.fill.background()

        txt(s, week, pl, Inches(1.65), Inches(3.9), Inches(0.45),
            size=13, bold=True, color=color)
        for i, b in enumerate(bullets):
            txt(s, "·  " + b, pl, Inches(2.2) + i * Inches(0.46),
                Inches(3.9), Inches(0.44), size=12, color=SLATE)

    # Term 2 footer
    rect(s, Inches(0.4), Inches(6.55), Inches(12.5), Inches(0.78), fill_color=NAV_MID)
    rect(s, Inches(0.4), Inches(6.55), Inches(12.5), Pt(2.5), fill_color=AMBER)
    txt(s, "Term 2 Coming Next:", Inches(0.6), Inches(6.63), Inches(2.5), Inches(0.4),
        size=13, bold=True, color=AMBER)
    term2 = ["🏥 DICOM Viewer", "🤖 AI Drug Interaction", "📈 Demand Forecasting (Prophet)",
             "🔐 pgcrypto Encryption", "🌍 PostGIS Proximity"]
    bx = Inches(3.2)
    for item in term2:
        w = pill(s, item, bx, Inches(6.7), fill=NAV_DARK, text_color=SLATE, size=11)
        bx += w + Inches(0.2)


def slide_thankyou(prs):
    """Slide 11 — Thank You / Demo."""
    s = blank_slide(prs)
    bg(s, NAV_DARK)

    # ECG bar
    rect(s, 0, Inches(6.78), SLIDE_W, Pt(3), fill_color=GREEN)
    rect(s, 0, Inches(6.8), SLIDE_W, Inches(0.7), fill_color=RGBColor(0x0A, 0x22, 0x38))

    txt(s, "MediTrack", Inches(0.5), Inches(1.5), Inches(12), Inches(1.4),
        size=68, bold=True, color=WHITE, align=PP_ALIGN.CENTER)

    txt(s, "Thank You · Questions Welcome",
        Inches(0.5), Inches(3.0), Inches(12), Inches(0.6),
        size=22, color=SLATE, align=PP_ALIGN.CENTER)

    rect(s, Inches(4), Inches(3.75), Inches(5.33), Pt(2), fill_color=GREEN)

    # Key numbers
    stats = [
        ("17", "Database Tables"),
        ("15", "Query Indexes"),
        ("4",  "Trigger Functions"),
        ("5",  "RBAC Roles"),
        ("97", "ICD-10 Codes"),
    ]
    sx = Inches(0.9)
    for num, label in stats:
        rect(s, sx, Inches(4.1), Inches(2.1), Inches(1.1), fill_color=NAV_MID)
        rect(s, sx, Inches(4.1), Inches(2.1), Pt(3), fill_color=GREEN)
        txt(s, num, sx, Inches(4.15), Inches(2.1), Inches(0.6),
            size=30, bold=True, color=GREEN, align=PP_ALIGN.CENTER)
        txt(s, label, sx, Inches(4.75), Inches(2.1), Inches(0.4),
            size=11, color=SLATE, align=PP_ALIGN.CENTER)
        sx += Inches(2.3)

    txt(s, "BITS Pilani WILP  ·  SESAP ZC337  ·  Database Systems & Applications",
        Inches(0.5), Inches(5.5), Inches(12), Inches(0.4),
        size=13, color=GRAY, align=PP_ALIGN.CENTER)


# ── Main ──────────────────────────────────────────────────────────────────────

def build():
    prs = new_prs()
    slide_title(prs)
    slide_problem(prs)
    slide_architecture(prs)
    slide_data_model(prs)
    slide_db_layer(prs)
    slide_advanced_sql(prs)
    slide_rbac(prs)
    slide_transactions(prs)
    slide_stored_procedure(prs)
    slide_timeline(prs)
    slide_thankyou(prs)
    out = "/Users/I578504/DBSA PROJECT/MediTrack_Presentation.pptx"
    prs.save(out)
    print(f"Saved → {out}  ({len(prs.slides)} slides)")


if __name__ == "__main__":
    build()
