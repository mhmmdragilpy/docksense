import os
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.enum.text import PP_ALIGN
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE

def create_deck():
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank_slide_layout = prs.slide_layouts[6]

    # Palet Warna: Maritime Navy & Tech Blue
    NAVY_DARK = RGBColor(15, 23, 42)      # #0F172A (Dark Background)
    NAVY_CARD = RGBColor(30, 41, 59)      # #1E293B (Card Dark)
    WHITE = RGBColor(255, 255, 255)       # #FFFFFF
    SLATE_LIGHT = RGBColor(241, 245, 249) # #F1F5F9 (Light Background)
    SLATE_CARD = RGBColor(255, 255, 255)  # #FFFFFF (Card Light)
    BORDER_LIGHT = RGBColor(226, 232, 240)# #E2E8F0
    TEXT_MAIN = RGBColor(15, 23, 42)      # #0F172A
    TEXT_MUTED = RGBColor(100, 116, 139)  # #64748B
    BLUE_ACCENT = RGBColor(37, 99, 235)   # #2563EB
    BLUE_LIGHT = RGBColor(239, 246, 255)  # #EFF6FF
    AMBER_WARN = RGBColor(217, 119, 6)    # #D97706
    AMBER_LIGHT = RGBColor(254, 243, 199) # #FEF3C7
    EMERALD = RGBColor(16, 185, 129)      # #10B981
    EMERALD_LIGHT = RGBColor(209, 250, 229)# #D1FAE5
    PURPLE = RGBColor(147, 51, 234)       # #9333EA

    # Helper: Tambah background warna
    def set_slide_background(slide, color):
        bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(13.333), Inches(7.5))
        bg.fill.solid()
        bg.fill.fore_color.rgb = color
        bg.line.fill.background()
        return bg

    # Helper: Tambah kartu kotak dengan rounded / border
    def add_card(slide, left, top, width, height, bg_color=WHITE, border_color=BORDER_LIGHT):
        shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
        shape.fill.solid()
        shape.fill.fore_color.rgb = bg_color
        if border_color:
            shape.line.color.rgb = border_color
            shape.line.width = Pt(1.5)
        else:
            shape.line.fill.background()
        return shape

    # Helper: Tambah header slide standar
    def add_slide_header(slide, tag_text, title_text, subtitle_text=None, is_dark=False):
        # Tag pill
        tag_box = slide.shapes.add_textbox(Inches(0.8), Inches(0.5), Inches(8), Inches(0.4))
        tf_tag = tag_box.text_frame
        tf_tag.word_wrap = True
        tf_tag.margin_left = tf_tag.margin_top = tf_tag.margin_right = tf_tag.margin_bottom = 0
        p_tag = tf_tag.paragraphs[0]
        p_tag.text = tag_text.upper()
        p_tag.font.bold = True
        p_tag.font.size = Pt(11)
        p_tag.font.color.rgb = RGBColor(96, 165, 250) if is_dark else BLUE_ACCENT

        # Title
        title_box = slide.shapes.add_textbox(Inches(0.8), Inches(0.85), Inches(11.7), Inches(0.6))
        tf_title = title_box.text_frame
        tf_title.word_wrap = True
        tf_title.margin_left = tf_title.margin_top = tf_title.margin_right = tf_title.margin_bottom = 0
        p_title = tf_title.paragraphs[0]
        p_title.text = title_text
        p_title.font.bold = True
        p_title.font.size = Pt(24)
        p_title.font.color.rgb = WHITE if is_dark else TEXT_MAIN

        # Subtitle jika ada
        if subtitle_text:
            sub_box = slide.shapes.add_textbox(Inches(0.8), Inches(1.45), Inches(11.7), Inches(0.45))
            tf_sub = sub_box.text_frame
            tf_sub.word_wrap = True
            tf_sub.margin_left = tf_sub.margin_top = tf_sub.margin_right = tf_sub.margin_bottom = 0
            p_sub = tf_sub.paragraphs[0]
            p_sub.text = subtitle_text
            p_sub.font.size = Pt(13)
            p_sub.font.color.rgb = RGBColor(148, 163, 184) if is_dark else TEXT_MUTED

    # ==========================================================
    # SLIDE 1: COVER
    # ==========================================================
    s1 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s1, NAVY_DARK)

    # Decorative Card Header
    add_card(s1, Inches(0.8), Inches(1.2), Inches(5.2), Inches(0.4), RGBColor(30, 41, 59), None)
    tag = s1.shapes.add_textbox(Inches(1.0), Inches(1.22), Inches(4.8), Inches(0.35))
    tf = tag.text_frame
    p = tf.paragraphs[0]
    p.text = "PORT LOGISTICS & SMART PORT INTELLIGENCE"
    p.font.bold = True
    p.font.size = Pt(11)
    p.font.color.rgb = RGBColor(96, 165, 250)

    # Title
    t_box = s1.shapes.add_textbox(Inches(0.8), Inches(1.8), Inches(11.5), Inches(1.8))
    tf = t_box.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = "Dari Bottleneck Pelabuhan ke Layanan Prediktif"
    p.font.bold = True
    p.font.size = Pt(36)
    p.font.color.rgb = WHITE

    p2 = tf.add_paragraph()
    p2.text = "Workflow Transformasi Bisnis Lapangan Penumpukan Menggunakan AI & Machine Learning (Dock-Sense)"
    p2.font.size = Pt(18)
    p2.font.color.rgb = RGBColor(148, 163, 184)
    p2.space_before = Pt(12)

    # 3 Summary Pillar Cards on Cover
    pillars = [
        ("01. Masalah Bisnis Riil", "Yard Congestion, Dwell Time tak terkendali, dan pemborosan re-handling alat berat di terminal."),
        ("02. The Technological Bridge", "Ekstraksi manifest pra-kedatangan (BAPLIE) + Ensemble Tree (XGBoost & LightGBM)."),
        ("03. Solusi Layanan Terpadu", "Dock-Sense: Peringatan Dini Kepadatan (EWS) & Preskriptif Penataan K-Prototypes.")
    ]
    for i, (head, desc) in enumerate(pillars):
        left = Inches(0.8 + i * 3.9)
        add_card(s1, left, Inches(4.2), Inches(3.7), Inches(2.3), NAVY_CARD, RGBColor(51, 65, 85))
        box = s1.shapes.add_textbox(left + Inches(0.25), Inches(4.4), Inches(3.2), Inches(1.9))
        tf = box.text_frame
        tf.word_wrap = True
        p_h = tf.paragraphs[0]
        p_h.text = head
        p_h.font.bold = True
        p_h.font.size = Pt(15)
        p_h.font.color.rgb = RGBColor(147, 197, 253)

        p_d = tf.add_paragraph()
        p_d.text = desc
        p_d.font.size = Pt(12)
        p_d.font.color.rgb = RGBColor(203, 213, 225)
        p_d.space_before = Pt(8)

    # Footer note
    f_box = s1.shapes.add_textbox(Inches(0.8), Inches(6.8), Inches(11.5), Inches(0.4))
    tf = f_box.text_frame
    p_f = tf.paragraphs[0]
    p_f.text = "Tugas Akhir Informatika (IF-47-SEAL.01) — Telkom University | Pemodelan: XGBoost, LightGBM, K-Prototypes"
    p_f.font.size = Pt(11)
    p_f.font.color.rgb = RGBColor(100, 116, 139)

    # ==========================================================
    # SLIDE 2: THE BUSINESS PROBLEM
    # ==========================================================
    s2 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s2, SLATE_LIGHT)
    add_slide_header(s2, "Fase 1: Realita Industri", "Masalah Bisnis: Krisis Kepadatan di Lapangan Peti Kemas", 
                     "Volume kargo global meningkat, namun lahan fisik pelabuhan bersifat terbatas dan ekspansi tanah sangat mahal.")

    # 3 Problem Cards
    cards_data = [
        ("Volume Melonjak vs Lahan Tetap", "Laporan UNCTAD 2023 mencatat kenaikan volume peti kemas tahunan. Namun, terminal tidak bisa memperluas storage yard secara instan akibat kendala geografi dan biaya investasi tanah dermaga yang astronomis.", "Kapasitas Lahan Terbatas"),
        ("Tingginya Container Dwell Time", "Peti kemas mengendap di lapangan (dwelling time) melebihi batas ideal (sering > 5-7 hari) akibat kelambatan kepabeanan, dokumen impor, atau truk pengangkut belum menjemput kargo.", "Waktu Inap Tak Terkendali"),
        ("Tebakan Manual & Aturan Statis", "Operator yard planner saat ini hanya mengandalkan penilaian ahli (expert judgment) dan aturan penumpukan statis yang gagal merespons deviasi keterlambatan kapal (vessel delay).", "Keputusan Tidak Presisi")
    ]
    for i, (title, desc, badge) in enumerate(cards_data):
        left = Inches(0.8 + i * 3.9)
        add_card(s2, left, Inches(2.2), Inches(3.7), Inches(4.5), WHITE, BORDER_LIGHT)

        # Badge
        badge_box = s2.shapes.add_textbox(left + Inches(0.3), Inches(2.4), Inches(3.1), Inches(0.35))
        tf_b = badge_box.text_frame
        p_b = tf_b.paragraphs[0]
        p_b.text = f"● {badge.upper()}"
        p_b.font.bold = True
        p_b.font.size = Pt(10)
        p_b.font.color.rgb = AMBER_WARN

        # Content
        c_box = s2.shapes.add_textbox(left + Inches(0.3), Inches(2.9), Inches(3.1), Inches(3.5))
        tf_c = c_box.text_frame
        tf_c.word_wrap = True
        p_t = tf_c.paragraphs[0]
        p_t.text = title
        p_t.font.bold = True
        p_t.font.size = Pt(17)
        p_t.font.color.rgb = TEXT_MAIN

        p_d = tf_c.add_paragraph()
        p_d.text = desc
        p_d.font.size = Pt(12)
        p_d.font.color.rgb = TEXT_MUTED
        p_d.space_before = Pt(12)

    # ==========================================================
    # SLIDE 3: EFEK DOMINO FINANSIAL & OPERASIONAL
    # ==========================================================
    s3 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s3, SLATE_LIGHT)
    add_slide_header(s3, "Fase 2: Dampak Bisnis", "Efek Domino: Mengapa Yard Congestion Sangat Mahal?",
                     "Kesalahan penataan awal memicu rantai kerugian operasional dan denda finansial bernilai miliaran rupiah.")

    domino_items = [
        ("1. Stacking Acak", "Kontainer yang cepat diambil tertindih di bawah kontainer yang menginap lama.", AMBER_LIGHT, AMBER_WARN),
        ("2. Pemindahan Berulang", "Crane RTG/Reach Stacker terpaksa membongkar-pasang tumpukan (Re-handling 3-5x per box).", BLUE_LIGHT, BLUE_ACCENT),
        ("3. Antrean Truk Gerbang", "Truk trailer luar pelabuhan macet berjam-jam menunggu proses relokasi kotak oleh crane.", BLUE_LIGHT, BLUE_ACCENT),
        ("4. Denda & Kerugian", "Biaya demurrage, pemborosan solar alat berat, dan reputasi terminal jatuh di mata shipping line.", RGBColor(254, 226, 226), RGBColor(220, 38, 38))
    ]

    for i, (title, desc, bg_c, text_c) in enumerate(domino_items):
        top_pos = Inches(2.1 + i * 1.15)
        add_card(s3, Inches(0.8), top_pos, Inches(11.7), Inches(0.95), bg_c, None)

        box = s3.shapes.add_textbox(Inches(1.1), top_pos + Inches(0.12), Inches(11.1), Inches(0.7))
        tf = box.text_frame
        tf.word_wrap = True
        p1 = tf.paragraphs[0]
        p1.text = title
        p1.font.bold = True
        p1.font.size = Pt(15)
        p1.font.color.rgb = text_c

        p2 = tf.add_paragraph()
        p2.text = desc
        p2.font.size = Pt(12)
        p2.font.color.rgb = TEXT_MAIN
        p2.space_before = Pt(3)

    # Bottom summary metric
    m_box = s3.shapes.add_textbox(Inches(0.8), Inches(6.8), Inches(11.7), Inches(0.4))
    tf = m_box.text_frame
    p = tf.paragraphs[0]
    p.text = "💡 Studi Literatur: Relokasi peti kemas (re-handling) menyumbang hingga 30-40% total waktu dan konsumsi energi crane di yard."
    p.font.bold = True
    p.font.size = Pt(11)
    p.font.color.rgb = BLUE_ACCENT

    # ==========================================================
    # SLIDE 4: THE GAP & OPPORTUNITY
    # ==========================================================
    s4 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s4, SLATE_LIGHT)
    add_slide_header(s4, "Fase 3: Titik Balik Strategis", "Kesenjangan Solusi: Konvensional vs. Era Predictive Port",
                     "Terminal Operating System (TOS) eksisting mencatat transaksi secara pasif, tetapi tidak memiliki kecerdasan prediktif.")

    # Left Column: Conventional
    add_card(s4, Inches(0.8), Inches(2.2), Inches(5.6), Inches(4.5), WHITE, BORDER_LIGHT)
    l_box = s4.shapes.add_textbox(Inches(1.1), Inches(2.4), Inches(5.0), Inches(4.0))
    tf_l = l_box.text_frame
    tf_l.word_wrap = True
    p = tf_l.paragraphs[0]
    p.text = "Pendekatan Konvensional (Status Quo)"
    p.font.bold = True
    p.font.size = Pt(18)
    p.font.color.rgb = RGBColor(220, 38, 38)

    points_l = [
        "Reaktif: Tindakan baru diambil saat blok yard sudah macet (utilitas > 90%).",
        "Aturan Penataan Kaku: Hanya membedakan ukuran fisik (20-ft vs 40-ft) tanpa mengetahui kapan kontainer akan keluar.",
        "Manual Intuisi: Yard planner memperkirakan durasi bongkar berdasarkan kebiasaan pribadi operator.",
        "Silo Informasi: Dokumen manifes kapal tidak dihubungkan dengan pola historis importir."
    ]
    for pt in points_l:
        p_pt = tf_l.add_paragraph()
        p_pt.text = f"❌  {pt}"
        p_pt.font.size = Pt(12)
        p_pt.font.color.rgb = TEXT_MUTED
        p_pt.space_before = Pt(12)

    # Right Column: Predictive Intelligence
    add_card(s4, Inches(6.8), Inches(2.2), Inches(5.7), Inches(4.5), BLUE_LIGHT, BLUE_ACCENT)
    r_box = s4.shapes.add_textbox(Inches(7.1), Inches(2.4), Inches(5.1), Inches(4.0))
    tf_r = r_box.text_frame
    tf_r.word_wrap = True
    p = tf_r.paragraphs[0]
    p.text = "Pendekatan Prediktif (Dock-Sense)"
    p.font.bold = True
    p.font.size = Pt(18)
    p.font.color.rgb = BLUE_ACCENT

    points_r = [
        "Proaktif: Notifikasi peringatan dini menyala sebelum kapal tiba (Pre-Arrival Lead Time).",
        "Prediksi Presisi per Kontainer: Machine learning menghitung dwell time individu berdasarkan pola historis manifes.",
        "Rekomendasi Tata Letak Cerdas: Klasterisasi data campuran menempatkan kargo cepat di lapisan atas & dekat gate.",
        "Otomatisasi Penuh: Terintegrasi dalam dashboard web berbasis Three-Tier Architecture."
    ]
    for pt in points_r:
        p_pt = tf_r.add_paragraph()
        p_pt.text = f"✅  {pt}"
        p_pt.font.size = Pt(12)
        p_pt.font.color.rgb = TEXT_MAIN
        p_pt.space_before = Pt(12)

    # ==========================================================
    # SLIDE 5: ARSITEKTUR SOLUSI DOCK-SENSE
    # ==========================================================
    s5 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s5, NAVY_DARK)
    add_slide_header(s5, "Fase 4: Solusi Layanan Teknologi", "Dock-Sense: Predictive Port Intelligence Platform",
                     "Platform hibrida kecerdasan buatan dan rekayasa perangkat lunak modern untuk mengoptimalkan operasional lapangan.", is_dark=True)

    arch_layers = [
        ("Layer 1: Data Ingestion & Storage", "File Manifes BAPLIE + Database SQLite (Drizzle ORM) untuk tracking inventaris kontainer secara cepat & type-safe.", RGBColor(51, 65, 85)),
        ("Layer 2: AI Predictive Engine (Python)", "XGBoost & LightGBM Regressor: Mengestimasi jam inap kontainer dengan akurasi galat minimal (RMSE & MAE).", RGBColor(59, 130, 246)),
        ("Layer 3: Optimization & Zoning (K-Prototypes)", "Mengelompokkan kargo campuran (numerik + kategorik) ke klaster Fast, Medium, dan Slow Moving.", RGBColor(147, 51, 234)),
        ("Layer 4: Early Warning System (EWS Engine)", "Rule-based occupancy monitor yang memicu status WARNING (>75%) dan CRITICAL (>85%) sebelum bottleneck.", RGBColor(217, 119, 6)),
        ("Layer 5: Presentation & Dashboard (React Web)", "Visualisasi 2D Yard Stacking, gauge rasio kepadatan lapangan, dan rekomendasi slot real-time.", RGBColor(16, 185, 129))
    ]

    for i, (title, desc, color) in enumerate(arch_layers):
        top_pos = Inches(2.2 + i * 0.95)
        add_card(s5, Inches(0.8), top_pos, Inches(11.7), Inches(0.8), NAVY_CARD, color)

        box = s5.shapes.add_textbox(Inches(1.1), top_pos + Inches(0.1), Inches(11.1), Inches(0.6))
        tf = box.text_frame
        tf.word_wrap = True
        p1 = tf.paragraphs[0]
        p1.text = title
        p1.font.bold = True
        p1.font.size = Pt(14)
        p1.font.color.rgb = WHITE

        p2 = tf.add_paragraph()
        p2.text = desc
        p2.font.size = Pt(11)
        p2.font.color.rgb = RGBColor(203, 213, 225)
        p2.space_before = Pt(2)

    # ==========================================================
    # SLIDE 6: END-TO-END WORKFLOW DIAGRAM
    # ==========================================================
    s6 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s6, SLATE_LIGHT)
    add_slide_header(s6, "Fase 5: Alur Kerja Operasional", "Workflow Lengkap: Dari Manifes Kapal Hingga Eksekusi Lapangan",
                     "5 Langkah sistematis bagaimana data mentah logistik diubah menjadi aksi operasional di pelabuhan.")

    wf_steps = [
        ("Langkah 1", "Upload Manifes BAPLIE", "Dokumen pra-kedatangan diunggah 24-48 jam sebelum kapal bersandar.", BLUE_ACCENT),
        ("Langkah 2", "Prediksi Dwell Time", "Model XGBoost / LightGBM memperkirakan durasi inap setiap kontainer.", PURPLE),
        ("Langkah 3", "Klasterisasi Tata Letak", "K-Prototypes memetakan kontainer ke blok zonasi optimal.", EMERALD),
        ("Langkah 4", "Evaluasi EWS Kapasitas", "Sistem memeriksa apakah kuota blok melebihi batas aman (Threshold).", AMBER_WARN),
        ("Langkah 5", "Instruksi Operator", "Operator derek crane menerima visualisasi slot penempatan di dashboard.", BLUE_ACCENT)
    ]

    for i, (step, title, desc, col) in enumerate(wf_steps):
        left = Inches(0.8 + i * 2.38)
        add_card(s6, left, Inches(2.3), Inches(2.25), Inches(4.3), WHITE, BORDER_LIGHT)

        # Header tag step
        add_card(s6, left + Inches(0.15), Inches(2.5), Inches(1.95), Inches(0.4), col, None)
        s_box = s6.shapes.add_textbox(left + Inches(0.2), Inches(2.55), Inches(1.85), Inches(0.3))
        tf_s = s_box.text_frame
        p_s = tf_s.paragraphs[0]
        p_s.text = step.upper()
        p_s.font.bold = True
        p_s.font.size = Pt(11)
        p_s.font.color.rgb = WHITE
        p_s.alignment = PP_ALIGN.CENTER

        # Body
        b_box = s6.shapes.add_textbox(left + Inches(0.15), Inches(3.1), Inches(1.95), Inches(3.3))
        tf_b = b_box.text_frame
        tf_b.word_wrap = True
        p_t = tf_b.paragraphs[0]
        p_t.text = title
        p_t.font.bold = True
        p_t.font.size = Pt(14)
        p_t.font.color.rgb = TEXT_MAIN

        p_d = tf_b.add_paragraph()
        p_d.text = desc
        p_d.font.size = Pt(11)
        p_d.font.color.rgb = TEXT_MUTED
        p_d.space_before = Pt(8)

    # ==========================================================
    # SLIDE 7: DETAIL TEKNIS AI
    # ==========================================================
    s7 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s7, SLATE_LIGHT)
    add_slide_header(s7, "Fase 6: Komputasi Cerdas", "Inti Kecerdasan Buatan: Prediksi Durasi & Klasterisasi Lapangan",
                     "Kombinasi Supervised Regression untuk kepresisian waktu dan Unsupervised Clustering untuk zonasi ruang.")

    # Left: XGBoost vs LightGBM
    add_card(s7, Inches(0.8), Inches(2.2), Inches(5.6), Inches(4.5), WHITE, BORDER_LIGHT)
    box_l = s7.shapes.add_textbox(Inches(1.1), Inches(2.4), Inches(5.0), Inches(4.0))
    tf_l = box_l.text_frame
    tf_l.word_wrap = True
    p = tf_l.paragraphs[0]
    p.text = "1. Prediksi Dwell Time (Supervised Regression)"
    p.font.bold = True
    p.font.size = Pt(16)
    p.font.color.rgb = BLUE_ACCENT

    xgb_details = [
        "Algoritma: XGBoost vs LightGBM (Ensemble Tree Boosting).",
        "Fitur Input: Berat tonase, ukuran ISO (20GP / 40HC), operator pelayaran, dan status impor.",
        "Kelebihan: Mampu menangkap hubungan non-linear dan korelasi tersembunyi dari data historis ribuan kapal.",
        "Evaluasi Saintifik: Metrik RMSE dan MAE untuk memastikan rata-rata simpangan galat sekecil mungkin."
    ]
    for d in xgb_details:
        p_d = tf_l.add_paragraph()
        p_d.text = f"• {d}"
        p_d.font.size = Pt(12)
        p_d.font.color.rgb = TEXT_MAIN
        p_d.space_before = Pt(8)

    # Right: K-Prototypes
    add_card(s7, Inches(6.8), Inches(2.2), Inches(5.7), Inches(4.5), WHITE, BORDER_LIGHT)
    box_r = s7.shapes.add_textbox(Inches(7.1), Inches(2.4), Inches(5.1), Inches(4.0))
    tf_r = box_r.text_frame
    tf_r.word_wrap = True
    p = tf_r.paragraphs[0]
    p.text = "2. Rekomendasi Tata Letak (K-Prototypes Clustering)"
    p.font.bold = True
    p.font.size = Pt(16)
    p.font.color.rgb = PURPLE

    kproto_details = [
        "Tantangan: Data peti kemas bersifat campuran (numerik seperti tonase & waktu; kategorik seperti kode rute).",
        "Metode Jarak Campuran: Jarak Euclidean (numerik) + Hamming Matching Dissimilarity (kategorik).",
        "Output Klaster:",
        "  - Klaster 0 (Fast Dwell): Penempatan di bay depan / dekat gate keluar.",
        "  - Klaster 1 (Medium Dwell): Penempatan di area tengah lapangan.",
        "  - Klaster 2 (Slow Dwell): Blok penyangga agar tidak menghalangi rotasi.",
        "Evaluasi: Silhouette Score & Rasio Reduksi Re-handling."
    ]
    for d in kproto_details:
        p_d = tf_r.add_paragraph()
        p_d.text = f"• {d}"
        p_d.font.size = Pt(11)
        p_d.font.color.rgb = TEXT_MAIN
        p_d.space_before = Pt(5)

    # ==========================================================
    # SLIDE 8: EARLY WARNING SYSTEM & WEB DASHBOARD
    # ==========================================================
    s8 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s8, SLATE_LIGHT)
    add_slide_header(s8, "Fase 7: Layanan Aplikasi Pengguna", "Early Warning System & Interactive Yard Dashboard",
                     "Menjembatani komputasi analitik menjadi antarmuka visual penunjang keputusan (Decision Support System).")

    views = [
        ("Sistem Peringatan Dini (EWS)", "Rule Engine otomatis memantau rasio okupansi:\n• NORMAL (<75%): Operasional lancar.\n• WARNING (75-84%): Notifikasi kuning, pembatasan alokasi baru.\n• CRITICAL (≥85%): Alarm merah darurat, rekomendasi pengalihan blok."),
        ("Visualisasi Yard 2D Stacking", "Memetakan kontainer berdasarkan Bay, Row, dan Tier secara interaktif. Warna kontainer merepresentasikan klaster dwell time sehingga operator langsung mengetahui tumpukan berisiko."),
        ("Simulasi & Unggah Manifest", "Fitur drag-and-drop file BAPLIE/manifes dengan validasi skema Zod seketika, memungkinkan simulasi dampak sebelum kapal fisik berlabuh.")
    ]
    for i, (head, body) in enumerate(views):
        left = Inches(0.8 + i * 3.9)
        add_card(s8, left, Inches(2.2), Inches(3.7), Inches(4.5), WHITE, BORDER_LIGHT)

        box = s8.shapes.add_textbox(left + Inches(0.3), Inches(2.4), Inches(3.1), Inches(4.1))
        tf = box.text_frame
        tf.word_wrap = True
        p_h = tf.paragraphs[0]
        p_h.text = head
        p_h.font.bold = True
        p_h.font.size = Pt(16)
        p_h.font.color.rgb = BLUE_ACCENT

        p_b = tf.add_paragraph()
        p_b.text = body
        p_b.font.size = Pt(12)
        p_b.font.color.rgb = TEXT_MAIN
        p_b.space_before = Pt(12)

    # ==========================================================
    # SLIDE 9: REKAPITULASI WORKFLOW DARI MASALAH KE LAYANAN
    # ==========================================================
    s9 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s9, SLATE_LIGHT)
    add_slide_header(s9, "Fase 8: Matriks Transformasi", "Perbandingan Alur Kerja: Sebelum vs. Sesudah Dock-Sense",
                     "Perubahan mendasar dalam operasional terminal peti kemas.")

    # Matriks Tabel Perbandingan
    add_card(s9, Inches(0.8), Inches(2.2), Inches(11.7), Inches(4.5), WHITE, BORDER_LIGHT)
    t_box = s9.shapes.add_textbox(Inches(1.0), Inches(2.4), Inches(11.3), Inches(4.0))
    tf_t = t_box.text_frame
    tf_t.word_wrap = True

    p = tf_t.paragraphs[0]
    p.text = "Transformasi Paradigma Operasional Pelabuhan"
    p.font.bold = True
    p.font.size = Pt(18)
    p.font.color.rgb = TEXT_MAIN

    table_data = [
        ("Dimensi Operasi", "Alur Kerja Manual (Tradisional)", "Alur Kerja Dock-Sense (Modern)"),
        ("Estimasi Waktu Inap", "Perkiraan statis atau intuisi operator yard.", "Prediksi individual berbasis Machine Learning (XGBoost/LightGBM)."),
        ("Antisipasi Kepadatan", "Reaktif saat blok macet dan antrean truk mengular.", "Peringatan dini (EWS) 24-48 jam sebelum kapal berlabuh."),
        ("Penataan Slot Tumpukan", "Berdasarkan ukuran fisik saja (20/40 ft).", "Zonasi data campuran (K-Prototypes) memisahkan kargo cepat & lambat."),
        ("Intensitas Re-handling", "Tinggi (3-5 kali pergerakan crane per box).", "Tereduksi signifikan karena kontainer cepat berada di lapisan atas."),
        ("Pengambilan Keputusan", "Tergantung pengalaman subjektif yard supervisor.", "Didukung visualisasi dashboard berbasis data objektif.")
    ]

    for row_idx, (col1, col2, col3) in enumerate(table_data):
        p_row = tf_t.add_paragraph()
        if row_idx == 0:
            p_row.text = f"{col1:<22} | {col2:<42} | {col3}"
            p_row.font.bold = True
            p_row.font.size = Pt(12)
            p_row.font.color.rgb = BLUE_ACCENT
        else:
            p_row.text = f"{col1:<22} | {col2:<42} | {col3}"
            p_row.font.size = Pt(11)
            p_row.font.color.rgb = TEXT_MAIN
        p_row.space_before = Pt(6)

    # ==========================================================
    # SLIDE 10: IMPACT & VALUE PROPOSITION
    # ==========================================================
    s10 = prs.slides.add_slide(blank_slide_layout)
    set_slide_background(s10, NAVY_DARK)
    add_slide_header(s10, "Fase 9: Nilai Bisnis & Masa Depan", "Dampak Bisnis & Kesimpulan Layanan Dock-Sense",
                     "Mewujudkan terminal pelabuhan yang lebih cepat, efisien bahan bakar, dan terprediksi.", is_dark=True)

    metrics = [
        ("Reduksi Re-handling", "Hingga 25-35%", "Menekan pergerakan sia-sia crane RTG dan menghemat solar."),
        ("Lead Time Alerting", "24-48 Jam", "Operator memiliki keleluasaan waktu menata blok sebelum kapal sandar."),
        ("Peningkatan Turnaround", "Lebih Cepat 20%", "Truk pengangkut luar dapat mengambil peti kemas tanpa menunggu bongkar ulang."),
        ("Smart Port Ready", "100% Data-Driven", "Mendukung visi Pelabuhan Cerdas (Smart & Green Port Indonesia).")
    ]

    for i, (title, stat, desc) in enumerate(metrics):
        left = Inches(0.8 + i * 2.95)
        add_card(s10, left, Inches(2.3), Inches(2.8), Inches(3.8), NAVY_CARD, RGBColor(51, 65, 85))

        box = s10.shapes.add_textbox(left + Inches(0.2), Inches(2.6), Inches(2.4), Inches(3.2))
        tf = box.text_frame
        tf.word_wrap = True

        p_t = tf.paragraphs[0]
        p_t.text = title
        p_t.font.bold = True
        p_t.font.size = Pt(13)
        p_t.font.color.rgb = RGBColor(148, 163, 184)

        p_s = tf.add_paragraph()
        p_s.text = stat
        p_s.font.bold = True
        p_s.font.size = Pt(24)
        p_s.font.color.rgb = RGBColor(96, 165, 250)
        p_s.space_before = Pt(10)

        p_d = tf.add_paragraph()
        p_d.text = desc
        p_d.font.size = Pt(11)
        p_d.font.color.rgb = RGBColor(203, 213, 225)
        p_d.space_before = Pt(10)

    current_dir = os.path.dirname(os.path.abspath(__file__))
    project_root = os.path.abspath(os.path.join(current_dir, ".."))
    output_path = os.path.join(project_root, "TUGAS", "Workflow_Bisnis_Pelabuhan_ke_DockSense.pptx")
    prs.save(output_path)

if __name__ == "__main__":
    create_deck()
