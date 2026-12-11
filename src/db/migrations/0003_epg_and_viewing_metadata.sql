-- StreamX Phase 3: EPG Schedules, Channel Branding & Content Viewing Metadata

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS last_channel_id TEXT;

ALTER TABLE channels
  ADD COLUMN IF NOT EXISTS logo_code TEXT NOT NULL DEFAULT 'SX',
  ADD COLUMN IF NOT EXISTS stream_status TEXT NOT NULL DEFAULT 'open_reference';

ALTER TABLE movies
  ADD COLUMN IF NOT EXISTS original_lang TEXT NOT NULL DEFAULT 'ar',
  ADD COLUMN IF NOT EXISTS rating_score NUMERIC(3, 1) NOT NULL DEFAULT 8.4;

ALTER TABLE series
  ADD COLUMN IF NOT EXISTS original_lang TEXT NOT NULL DEFAULT 'tr',
  ADD COLUMN IF NOT EXISTS rating_score NUMERIC(3, 1) NOT NULL DEFAULT 8.7;

CREATE TABLE IF NOT EXISTS epg_programs (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  slot_index INTEGER NOT NULL CHECK (slot_index >= 0),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  title_ar TEXT NOT NULL,
  title_en TEXT NOT NULL,
  title_tr TEXT NOT NULL,
  description_ar TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  description_tr TEXT NOT NULL DEFAULT '',
  category_label TEXT NOT NULL DEFAULT 'Broadcast',
  is_demo_schedule BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_id, slot_index)
);

CREATE INDEX IF NOT EXISTS idx_epg_programs_channel ON epg_programs(channel_id, slot_index);

-- Update seeded channels & titles with authentic metadata
UPDATE channels SET logo_code = 'SXN', stream_status = 'open_reference' WHERE id = 'ch_streamx_news_intl';
UPDATE channels SET logo_code = 'BSP', stream_status = 'licensed_demo' WHERE id = 'ch_bosphorus_doc';
UPDATE channels SET logo_code = 'ORC', stream_status = 'licensed_demo' WHERE id = 'ch_arabia_cinema';
UPDATE channels SET logo_code = 'LVT', stream_status = 'open_reference' WHERE id = 'ch_levant_heritage';
UPDATE channels SET logo_code = 'GLF', stream_status = 'licensed_demo' WHERE id = 'ch_gulf_sports_analysis';
UPDATE channels SET logo_code = 'NIL', stream_status = 'licensed_demo' WHERE id = 'ch_cairo_classic';

UPDATE movies SET original_lang = 'ar', rating_score = 8.6 WHERE id = 'title_desert_lantern';
UPDATE movies SET original_lang = 'tr', rating_score = 8.3 WHERE id = 'title_mediterranean_noir';
UPDATE movies SET original_lang = 'en', rating_score = 8.9 WHERE id = 'title_big_buck_family';

UPDATE series SET original_lang = 'tr', rating_score = 9.1 WHERE id = 'title_bosphorus_horizon';
UPDATE series SET original_lang = 'ar', rating_score = 8.8 WHERE id = 'title_levant_courtyards';
UPDATE series SET original_lang = 'en', rating_score = 8.2 WHERE id = 'title_studio_archive';

-- Seed recurring 2-slot EPG guide per licensed channel
INSERT INTO epg_programs (
  id, channel_id, slot_index, duration_minutes,
  title_ar, title_en, title_tr,
  description_ar, description_en, description_tr,
  category_label, is_demo_schedule
) VALUES
  (
    'epg_sxn_0', 'ch_streamx_news_intl', 0, 60,
    'النشرة الاقتصادية العالمية', 'Global Markets Desk', 'Küresel Piyasalar Masası',
    'تحليل مباشر لمؤشرات إسطنبول والخليج والأسواق الأوروبية.',
    'Live coverage of Istanbul, Gulf equities, and European currency desks.',
    'İstanbul, Körfez borsaları ve Avrupa piyasalarından canlı analiz.',
    'News', TRUE
  ),
  (
    'epg_sxn_1', 'ch_streamx_news_intl', 1, 60,
    'أفق التكنولوجيا والإعلام', 'Tech & Broadcast Brief', 'Teknoloji ve Medya Özeti',
    'تقرير خاص حول البنية السحابية وشبكات البث الحديثة.',
    'Special report on cloud infrastructure and low-latency streaming.',
    'Bulut altyapısı ve düşük gecikmeli yayın ağları özel dosyası.',
    'Analysis', TRUE
  ),
  (
    'epg_bsp_0', 'ch_bosphorus_doc', 0, 60,
    'جسور على مضيق البوسفور', 'Bridges of the Bosphorus', 'Boğaz’ın Köprüleri',
    'وثائقي معماري يرصد الهندسة البحرية عبر قرنين.',
    'Architectural documentary tracing maritime engineering across two centuries.',
    'İki yüzyıllık deniz mühendisliğini inceleyen mimari belgesel.',
    'Documentary', TRUE
  ),
  (
    'epg_bsp_1', 'ch_bosphorus_doc', 1, 60,
    'تاريخ المراصد القديمة', 'Ancient Observatories', 'Kadim Gözlemevleri',
    'رحلة بصرية في علوم الفلك في إسطنبول ودمشق.',
    'Visual journey through historic astronomy across Istanbul and Damascus.',
    'İstanbul ve Şam’daki tarihi astronomi mirasına görsel bir yolculuk.',
    'History', TRUE
  ),
  (
    'epg_orc_0', 'ch_arabia_cinema', 0, 90,
    'سينما المهرجانات المستقلة', 'Festival Cinema Showcase', 'Festival Sineması Seçkisi',
    'عرض سينمائي لفيلم سينتل المرخص برخصة المشاع الإبداعي.',
    'Curated open-license screening of Blender Foundation’s Sintel.',
    'Blender Vakfı’nın açık lisanslı Sintel gösterimi.',
    'Cinema', TRUE
  ),
  (
    'epg_orc_1', 'ch_arabia_cinema', 1, 60,
    'حوار المخرجين', 'Directors Roundtable', 'Yönetmenler Masası',
    'لقاء مع صناع السينما المستقلة حول التصوير الليلي.',
    'Cinematographers discuss natural twilight grading and score design.',
    'Görüntü yönetmenleriyle gece çekimi ve film müziği sohbeti.',
    'Interview', TRUE
  ),
  (
    'epg_lvt_0', 'ch_levant_heritage', 0, 60,
    'ألحان الحجر والماء', 'Courtyard Acoustics', 'Taş Avlu Akustiği',
    'أمسية موسيقية تراثية من البيوت الدمشقية وماردين.',
    'Classical chamber performance recorded in limestone courtyards.',
    'Tarihi taş avlulardan klasik oda müziği dinletisi.',
    'Culture', TRUE
  ),
  (
    'epg_lvt_1', 'ch_levant_heritage', 1, 60,
    'معمار الأناضول والمشرق', 'Limestone Heritage', 'Anadolu ve Levant Mimarisi',
    'ترميم الحرف اليدوية والأسواق التاريخية.',
    'Preserving stone masonry and historic bazaar craftsmanship.',
    'Taş işçiliği ve tarihi çarşı zanaatlarının restorasyonu.',
    'Heritage', TRUE
  ),
  (
    'epg_glf_0', 'ch_gulf_sports_analysis', 0, 60,
    'استوديو التحليل التكتيكي', 'Matchday Tactical Desk', 'Maç Günü Taktik Analiz',
    'قراءة رقمية في تحركات الوسط والتحولات الهجومية.',
    'Data-driven breakdown of midfield pressing and transition metrics.',
    'Orta saha presi ve geçiş oyunu üzerine veri odaklı analiz.',
    'Sports', TRUE
  ),
  (
    'epg_glf_1', 'ch_gulf_sports_analysis', 1, 60,
    'حصاد الملاعب العالمية', 'World Arena Highlights', 'Dünya Sahalarından Özetler',
    'ملخص شامل لأبرز مواجهات الأسبوع.',
    'Comprehensive weekly roundup across international leagues.',
    'Uluslararası liglerden haftanın öne çıkan karşılaşmaları.',
    'Highlights', TRUE
  ),
  (
    'epg_nil_0', 'ch_cairo_classic', 0, 60,
    'كلاسيكيات المسرح العربي', 'Restored Stage Anthology', 'Restore Edilmiş Sahne Klasikleri',
    'عروض مسرحية مرممة بجودة بث متكيفة.',
    'Digitally restored evening stage dramas in adaptive HLS.',
    'Uyarlanabilir HLS kalitesiyle dijital olarak restore edilmiş tiyatro eserleri.',
    'Drama', TRUE
  ),
  (
    'epg_nil_1', 'ch_cairo_classic', 1, 60,
    'سهرة النيل الدرامية', 'Nile Evening Drama', 'Nil Akşam Draması',
    'قراءات في الأدب والدراما التلفزيونية الكلاسيكية.',
    'Retrospective feature on twentieth-century television storytelling.',
    'Yirminci yüzyıl televizyon draması üzerine özel seçki.',
    'Classic', TRUE
  )
ON CONFLICT (id) DO NOTHING;
