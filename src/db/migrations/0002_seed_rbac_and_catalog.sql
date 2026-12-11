-- StreamX Phase 2: Idempotent RBAC & Catalog Seed Migration

-- 1. Roles
INSERT INTO roles (id, slug, name, description) VALUES
  ('role_super_admin', 'super_admin', 'Super Admin', 'Full system authority including role management, billing, security audit, and catalog.'),
  ('role_admin', 'admin', 'Admin', 'Administrative authority over catalog, users, subscriptions, codes, and audit visibility.'),
  ('role_content_manager', 'content_manager', 'Content Manager', 'Manages channels, movies, series, seasons, episodes, categories, countries, and media sources.'),
  ('role_support', 'support', 'Support', 'Assists subscribers with devices, activation codes, subscription status, and notifications.'),
  ('role_user', 'user', 'User', 'Standard StreamX viewer account.')
ON CONFLICT (id) DO NOTHING;

-- 2. Permissions
INSERT INTO permissions (id, code, description) VALUES
  ('perm_admin_access', 'admin:access', 'Access isolated administrative console'),
  ('perm_catalog_write', 'catalog:write', 'Manage channels, movies, series, seasons, episodes, and taxonomy'),
  ('perm_plans_write', 'plans:write', 'Create and update subscription plans'),
  ('perm_codes_manage', 'codes:manage', 'Generate and revoke activation codes'),
  ('perm_subscriptions_manage', 'subscriptions:manage', 'Grant, renew, or cancel user subscriptions'),
  ('perm_payments_read', 'payments:read', 'View verified payment transactions'),
  ('perm_users_read', 'users:read', 'View user directory and devices'),
  ('perm_users_write', 'users:write', 'Update user status or support actions'),
  ('perm_roles_manage', 'roles:manage', 'Assign administrative and staff roles'),
  ('perm_notifications_send', 'notifications:send', 'Send targeted user notifications'),
  ('perm_audit_read', 'audit:read', 'View immutable admin audit logs')
ON CONFLICT (id) DO NOTHING;

-- 3. Role -> Permission Mappings
-- Super Admin: all permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT 'role_super_admin', id FROM permissions
ON CONFLICT DO NOTHING;

-- Admin: everything except roles:manage
INSERT INTO role_permissions (role_id, permission_id)
SELECT 'role_admin', id FROM permissions WHERE code <> 'roles:manage'
ON CONFLICT DO NOTHING;

-- Content Manager: admin access + catalog write
INSERT INTO role_permissions (role_id, permission_id) VALUES
  ('role_content_manager', 'perm_admin_access'),
  ('role_content_manager', 'perm_catalog_write')
ON CONFLICT DO NOTHING;

-- Support: admin access + users read/write + codes + subscriptions + notifications + payments read
INSERT INTO role_permissions (role_id, permission_id) VALUES
  ('role_support', 'perm_admin_access'),
  ('role_support', 'perm_users_read'),
  ('role_support', 'perm_users_write'),
  ('role_support', 'perm_codes_manage'),
  ('role_support', 'perm_subscriptions_manage'),
  ('role_support', 'perm_payments_read'),
  ('role_support', 'perm_notifications_send')
ON CONFLICT DO NOTHING;

-- 4. Countries
INSERT INTO countries (id, code, name_ar, name_en, name_tr, region, sort_order, is_active) VALUES
  ('tr', 'TR', 'تركيا', 'Turkey', 'Türkiye', 'Eurasia', 1, TRUE),
  ('sa', 'SA', 'السعودية', 'Saudi Arabia', 'Suudi Arabistan', 'MENA', 2, TRUE),
  ('ae', 'AE', 'الإمارات', 'United Arab Emirates', 'BAE', 'MENA', 3, TRUE),
  ('eg', 'EG', 'مصر', 'Egypt', 'Mısır', 'MENA', 4, TRUE),
  ('jo', 'JO', 'الأردن', 'Jordan', 'Ürdün', 'MENA', 5, TRUE),
  ('int', 'INT', 'عالمي', 'Global', 'Küresel', 'Global', 6, TRUE)
ON CONFLICT (id) DO NOTHING;

-- 5. Channel Categories & Genres
INSERT INTO channel_categories (id, slug, name_ar, name_en, name_tr, kind, sort_order, is_active) VALUES
  ('drama', 'drama', 'دراما وتشويق', 'Prestige Drama', 'Dram ve Gerilim', 'all', 1, TRUE),
  ('cinema', 'cinema', 'سينما عالمية', 'World Cinema', 'Dünya Sineması', 'movie', 2, TRUE),
  ('news', 'news', 'الأخبار والاقتصاد', 'News & Finance', 'Haber ve Ekonomi', 'live', 3, TRUE),
  ('doc', 'doc', 'وثائقيات وثقافة', 'Documentary', 'Belgesel', 'all', 4, TRUE),
  ('sports', 'sports', 'رياضة ومباشر', 'Sports & Live', 'Spor ve Canlı', 'live', 5, TRUE),
  ('animation', 'animation', 'رسوم متحركة وعائلة', 'Animation & Family', 'Animasyon ve Aile', 'movie', 6, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO genres (id, slug, name_ar, name_en, name_tr, sort_order, is_active) VALUES
  ('drama', 'drama', 'دراما وتشويق', 'Prestige Drama', 'Dram ve Gerilim', 1, TRUE),
  ('cinema', 'cinema', 'سينما عالمية', 'World Cinema', 'Dünya Sineması', 2, TRUE),
  ('doc', 'doc', 'وثائقيات وثقافة', 'Documentary', 'Belgesel', 3, TRUE),
  ('animation', 'animation', 'رسوم متحركة وعائلة', 'Animation & Family', 'Animasyon ve Aile', 4, TRUE)
ON CONFLICT (id) DO NOTHING;

-- 6. Subscription Plans (Monthly, Quarterly 3-Month, Annual)
INSERT INTO subscription_plans (
  id, slug, name_ar, name_en, name_tr, description_ar, description_en, description_tr,
  billing_cycle, duration_days, price_usd, price_try, price_eur, max_devices, max_quality, includes_live_tv, is_active, sort_order
) VALUES
  (
    'plan_essential_monthly', 'essential-monthly',
    'الباقة الأساسية الشهرية', 'Essential Monthly', 'Temel Aylık Plan',
    'بث HD لقنوات البث المباشر ومكتبة الأفلام والمسلسلات على جهازين.',
    'HD streaming for licensed Live TV, Movies, and Series across 2 linked devices.',
    '2 cihazda lisanslı Canlı TV, Film ve Diziler için HD yayın erişimi.',
    'monthly', 30, 7.99, 249.00, 7.49, 2, 'HD', TRUE, TRUE, 1
  ),
  (
    'plan_cinema_4k_monthly', 'cinema-4k-monthly',
    'باقة سينما 4K الشهرية', 'Cinema 4K Monthly', 'Sinema 4K Aylık Plan',
    'دقة 4K متكيفة مع HLS و MPEG-DASH، و4 أجهزة متصلة في وقت واحد.',
    'Adaptive 4K HDR via HLS & MPEG-DASH across 4 simultaneous linked devices.',
    '4 eşzamanlı cihazda HLS & MPEG-DASH ile uyarlanabilir 4K HDR yayın.',
    'monthly', 30, 12.99, 399.00, 11.99, 4, '4K', TRUE, TRUE, 2
  ),
  (
    'plan_cinema_quarterly', 'cinema-4k-quarterly',
    'باقة سينما 4K (3 أشهر)', 'Cinema 4K Quarterly', 'Sinema 4K 3 Aylık Plan',
    'باقة فصلية لمدة 90 يوماً بدقة 4K ودعم 4 أجهزة مع توفير 15%.',
    '90-day quarterly pass with 4K adaptive streaming across 4 devices and 15% savings.',
    '4 cihazda uyarlanabilir 4K yayın ve %15 tasarruf sağlayan 90 günlük 3 aylık paket.',
    'quarterly', 90, 32.99, 999.00, 29.99, 4, '4K', TRUE, TRUE, 3
  ),
  (
    'plan_annual_elite', 'annual-elite',
    'الباقة السنوية الشاملة', 'Annual Elite', 'Yıllık Elit Plan',
    'اشتراك سنوي بخصم 30% مع 6 أجهزة ودعم Android TV وأولوية البث المباشر.',
    'Annual pass saving 30%, supporting 6 devices including Android TV and priority live streams.',
    '%30 tasarruflu yıllık paket; Android TV dahil 6 cihaz desteği ve öncelikli canlı yayın.',
    'annual', 365, 99.00, 2990.00, 89.00, 6, '4K', TRUE, TRUE, 4
  )
ON CONFLICT (id) DO NOTHING;

-- 7. Live TV Channels
INSERT INTO channels (
  id, slug, name_ar, name_en, name_tr, description_ar, description_en, description_tr,
  country_id, category_id, poster_url, stream_type, channel_number, is_free_preview, is_featured, license_holder, is_active
) VALUES
  (
    'ch_streamx_news_intl', 'streamx-world-desk',
    'ستريم إكس الإخبارية الدولية', 'StreamX World Desk', 'StreamX Dünya Haber',
    'تغطية إخبارية وتحليلية على مدار الساعة لاقتصادات الشرق الأوسط وتركيا والأسواق العالمية.',
    '24/7 international newsroom covering MENA, Turkish markets, and global affairs.',
    'Türkiye, Orta Doğu ve küresel piyasalardan 7/24 canlı haber ve analiz yayını.',
    'tr', 'news', '/src/assets/images/studio_live_broadcast_1796992182505.jpg', 'hls', 101, TRUE, TRUE,
    'StreamX Open Test Broadcast (CC/Mux Sample)', TRUE
  ),
  (
    'ch_bosphorus_doc', 'bosphorus-documentary',
    'قناة البوسفور الوثائقية', 'Bosphorus Documentary', 'Boğaz Belgesel',
    'أفلام وثائقية مرخصة حول التاريخ، العمارة، والعلوم الطبيعية بتقنية MPEG-DASH.',
    'Licensed cultural, architectural, and natural history documentaries over MPEG-DASH.',
    'MPEG-DASH ile tarih, mimari ve doğa bilimleri üzerine lisanslı belgeseller.',
    'tr', 'doc', '/src/assets/images/hero_bosphorus_twilight_1796992181270.jpg', 'dash', 102, FALSE, TRUE,
    'DASH-IF Official Open Reference Feed', TRUE
  ),
  (
    'ch_arabia_cinema', 'arabia-cinema-live',
    'سينما الشرق المباشرة', 'Orient Cinema Live', 'Doğu Sinema Canlı',
    'عروض سينمائية متواصلة وأعمال مستقلة حائزة على جوائز المهرجانات.',
    'Continuous curated independent cinema and festival selections.',
    'Kesintisiz bağımsız sinema ve festival seçkileri.',
    'sa', 'cinema', '/src/assets/images/poster_desert_mirage_1796992182995.jpg', 'hls', 103, FALSE, FALSE,
    'Blender Foundation Open Movie Stream', TRUE
  ),
  (
    'ch_levant_heritage', 'levant-culture-hd',
    'تراث المشرق الثقافية', 'Levant Culture HD', 'Levant Kültür HD',
    'برامج ثقافية ومعمارية وموسيقية من مدن الشام والأناضول.',
    'Heritage arts, culinary architecture, and classical music from historic cities.',
    'Tarihi şehirlerden kültür, mimari ve klasik müzik programları.',
    'jo', 'doc', '/src/assets/images/poster_levant_courtyard_1796992181962.jpg', 'hls', 104, TRUE, FALSE,
    'Apple Developer Reference HLS Feed', TRUE
  ),
  (
    'ch_gulf_sports_analysis', 'gulf-arena-live',
    'أرينا الخليج الرياضية', 'Gulf Arena Live', 'Körfez Arena Canlı',
    'استوديوهات تحليلية مباشرة لأبرز البطولات الإقليمية والدولية.',
    'Live matchday analysis desks and international sports commentary.',
    'Bölgesel ve uluslararası turnuvalar için canlı maç analizi stüdyosu.',
    'ae', 'sports', '/src/assets/images/backdrop_mediterranean_noir_1796992182434.jpg', 'dash', 105, FALSE, FALSE,
    'Bitmovin Open Reference DASH Stream', TRUE
  ),
  (
    'ch_cairo_classic', 'nile-stage-hd',
    'مسرح النيل الكلاسيكي', 'Nile Stage HD', 'Nil Sahnesi HD',
    'أعمال درامية وكلاسيكيات مرممة بجودة بث عالية التباين.',
    'Restored stage classics and evening drama anthology broadcasts.',
    'Restore edilmiş klasikler ve akşam drama seçkileri.',
    'eg', 'drama', '/src/assets/images/poster_levant_courtyard_1796992181962.jpg', 'hls', 106, FALSE, FALSE,
    'Mux Open Reference HLS Feed', TRUE
  )
ON CONFLICT (id) DO NOTHING;

-- 8. Movies
INSERT INTO movies (
  id, slug, title_ar, title_en, title_tr, synopsis_ar, synopsis_en, synopsis_tr,
  poster_url, backdrop_url, release_year, duration_minutes, age_rating, country_id,
  cast_json, stream_type, is_featured, is_free_preview, license_holder, is_active
) VALUES
  (
    'title_desert_lantern', 'desert-lantern',
    'قنديل الصحراء', 'Lantern of the Dunes', 'Çöl Feneri',
    'رحلة بصرية شاعرية عبر الكثبان الليلية يقتفي فيها مسافر وحيد خريطة فلكية منسية في قلب الجزيرة العربية.',
    'A lone navigator follows an astronomical manuscript across starlit dunes in a visually arresting desert odyssey.',
    'Yalnız bir gezgin, yıldızlı çöllerin kalbinde unutulmuş bir astronomi haritasının izini sürer.',
    '/src/assets/images/poster_desert_mirage_1796992182995.jpg',
    '/src/assets/images/poster_desert_mirage_1796992182995.jpg',
    2026, 118, '13+', 'sa', '["Tariq Al-Harbi","Nadia Haddad"]'::jsonb, 'hls', TRUE, FALSE,
    'Blender Foundation Sintel CC-BY 3.0', TRUE
  ),
  (
    'title_mediterranean_noir', 'mediterranean-noir',
    'منارة الساحل المظلم', 'Coastal Signal', 'Kıyı Sinyali',
    'خلال عاصفة شتوية على الطريق الساحلي المتوسطي، يتلقى حارس منارة إشارة استغاثة مشفرة تقلب مجرى الليلة.',
    'During a winter squall along the Mediterranean cliffs, an isolated lighthouse keeper intercepts an encrypted maritime transmission.',
    'Akdeniz kıyısındaki fırtınalı bir gecede bir deniz feneri bekçisi şifreli bir yardım sinyali yakalar.',
    '/src/assets/images/backdrop_mediterranean_noir_1796992182434.jpg',
    '/src/assets/images/backdrop_mediterranean_noir_1796992182434.jpg',
    2025, 104, '16+', 'tr', '["Emre Yılmaz","Selma Karimi"]'::jsonb, 'dash', FALSE, FALSE,
    'DASH-IF Open Reference Film (CC)', TRUE
  ),
  (
    'title_big_buck_family', 'forest-chronicle',
    'حكاية الغابة الكبرى', 'Big Buck Bunny (CC)', 'Orman Masalı (CC)',
    'فيلم رسوم متحركة مفتوح الترخيص من مؤسسة بليندر يناسب المشاهدة العائلية بجودة عالية.',
    'Blender Foundation’s beloved open-source animated short feature presented in adaptive HLS & DASH.',
    'Blender Vakfı’nın ailece izlenebilen açık lisanslı yüksek çözünürlüklü animasyon filmi.',
    '/src/assets/images/hero_bosphorus_twilight_1796992181270.jpg',
    '/src/assets/images/hero_bosphorus_twilight_1796992181270.jpg',
    2025, 10, 'G', 'int', '["Blender Animation Studio"]'::jsonb, 'hls', FALSE, TRUE,
    'Blender Foundation CC-BY 3.0', TRUE
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO movie_genres (movie_id, genre_id) VALUES
  ('title_desert_lantern', 'cinema'),
  ('title_desert_lantern', 'drama'),
  ('title_mediterranean_noir', 'cinema'),
  ('title_mediterranean_noir', 'drama'),
  ('title_big_buck_family', 'animation'),
  ('title_big_buck_family', 'cinema')
ON CONFLICT DO NOTHING;

-- 9. Series, Seasons & Episodes
INSERT INTO series (
  id, slug, title_ar, title_en, title_tr, synopsis_ar, synopsis_en, synopsis_tr,
  poster_url, backdrop_url, release_year, episode_duration_minutes, age_rating, country_id,
  cast_json, stream_type, is_featured, is_free_preview, season_count, license_holder, is_active
) VALUES
  (
    'title_bosphorus_horizon', 'bosphorus-horizon',
    'أفق البوسفور', 'Bosphorus Horizon', 'Boğaz Ufku',
    'في إسطنبول المعاصرة، تتقاطع مصائر مهندسة معمارية وصحفي استقصائي حول مشروع مائي غامض يربط ضفتي البوسفور.',
    'In contemporary Istanbul, a structural architect and an investigative journalist uncover the hidden stakes behind a nocturnal Bosphorus crossing.',
    'Günümüz İstanbul’unda bir mimar ve araştırmacı gazeteci, Boğaz’ın iki yakasını birleştiren gizemli projenin ardındaki gerçeği ortaya çıkarır.',
    '/src/assets/images/poster_levant_courtyard_1796992181962.jpg',
    '/src/assets/images/hero_bosphorus_twilight_1796992181270.jpg',
    2026, 52, '16+', 'tr', '["Kerem Demir","Layla Al-Mansoor","Defne Kaya"]'::jsonb, 'hls', TRUE, TRUE, 2,
    'StreamX Original Demo (Blender CC Video)', TRUE
  ),
  (
    'title_levant_courtyards', 'levant-courtyards',
    'حكايات الدار الحجرية', 'Chronicles of Stone', 'Taş Avlunun Hikayeleri',
    'دراما تاريخية تتبع ثلاثة أجيال داخل دار حجرية عريقة بين ماردين ودمشق عبر تحولات القرن العشرين.',
    'A multi-generational family chronicle unfolding inside an ancient limestone courtyard between Mardin and Damascus.',
    'Mardin ve Şam arasındaki tarihi bir taş avluda üç kuşağın iç içe geçmiş öyküsü.',
    '/src/assets/images/poster_levant_courtyard_1796992181962.jpg',
    '/src/assets/images/poster_levant_courtyard_1796992181962.jpg',
    2026, 46, '12+', 'jo', '["Rami Khoury","Yasmin Nasser","Mert Özkan"]'::jsonb, 'hls', FALSE, TRUE, 1,
    'Apple Developer Sample HLS Stream', TRUE
  ),
  (
    'title_studio_archive', 'live-control-inside',
    'خلف غرفة البث', 'Inside the Broadcast Room', 'Yayın Odasının Perde Arkası',
    'سلسلة وثائقية تكشف كواليس البث المباشر عالي الدقة وهندسة الأنظمة السحابية الإعلامية.',
    'A technical documentary series profiling real-time broadcast control rooms and adaptive streaming engineers.',
    'Canlı yayın kontrol odalarını ve uyarlanabilir akış mühendisliğini konu alan belgesel dizisi.',
    '/src/assets/images/studio_live_broadcast_1796992182505.jpg',
    '/src/assets/images/studio_live_broadcast_1796992182505.jpg',
    2026, 38, 'G', 'ae', '["StreamX Editorial Unit"]'::jsonb, 'dash', FALSE, FALSE, 1,
    'Bitmovin Open Reference Stream', TRUE
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO series_genres (series_id, genre_id) VALUES
  ('title_bosphorus_horizon', 'drama'),
  ('title_bosphorus_horizon', 'doc'),
  ('title_levant_courtyards', 'drama'),
  ('title_levant_courtyards', 'doc'),
  ('title_studio_archive', 'doc')
ON CONFLICT DO NOTHING;

INSERT INTO seasons (id, series_id, season_number, title_ar, title_en, title_tr, release_year) VALUES
  ('season_bh_1', 'title_bosphorus_horizon', 1, 'الموسم الأول', 'Season 1', '1. Sezon', 2026),
  ('season_lc_1', 'title_levant_courtyards', 1, 'الموسم الأول', 'Season 1', '1. Sezon', 2026),
  ('season_sa_1', 'title_studio_archive', 1, 'الموسم الأول', 'Season 1', '1. Sezon', 2026)
ON CONFLICT (id) DO NOTHING;

INSERT INTO episodes (
  id, series_id, season_id, season_number, episode_number, title_ar, title_en, title_tr,
  synopsis_ar, synopsis_en, synopsis_tr, duration_minutes, thumbnail_url, stream_type, is_free_preview
) VALUES
  (
    'ep_bh_s1e1', 'title_bosphorus_horizon', 'season_bh_1', 1, 1,
    'الجسر الليلي', 'The Nocturnal Span', 'Gece Köprüsü',
    'انقطاع إشارة المراقبة البحرية يكشف مخططاً هندسياً غير معلن.',
    'A maritime sensor blackout exposes an undisclosed structural blueprint.',
    'Deniz sensöründeki kesinti gizli bir mühendislik planını ortaya çıkarır.',
    52, '/src/assets/images/hero_bosphorus_twilight_1796992181270.jpg', 'hls', TRUE
  ),
  (
    'ep_bh_s1e2', 'title_bosphorus_horizon', 'season_bh_1', 1, 2,
    'تيارات مضادة', 'Cross Currents', 'Karşı Akıntılar',
    'تبدأ ليلى وكرم تتبع ملفات المقاولين عبر الموانئ القديمة.',
    'Layla and Kerem trace contractor archives across the historic docks.',
    'Layla ve Kerem tarihi limanlardaki yüklenici kayıtlarının izini sürer.',
    49, '/src/assets/images/backdrop_mediterranean_noir_1796992182434.jpg', 'hls', FALSE
  ),
  (
    'ep_lc_s1e1', 'title_levant_courtyards', 'season_lc_1', 1, 1,
    'مفتاح الإيوان', 'Key to the Iwan', 'Eyvanın Anahtarı',
    'عودة الحفيد بعد غياب طويل لإعادة ترميم الدار القديمة.',
    'A grandson returns after decades abroad to restore the limestone courtyard.',
    'Torun, tarihi taş avluyu restore etmek için yıllar sonra geri döner.',
    46, '/src/assets/images/poster_levant_courtyard_1796992181962.jpg', 'hls', TRUE
  ),
  (
    'ep_sa_s1e1', 'title_studio_archive', 'season_sa_1', 1, 1,
    'زمن استجابة الصفر', 'Low-Latency Frame', 'Düşük Gecikme Çerçevesi',
    'كيف تصل إشارة البث المباشر من الكاميرا إلى الشاشات في ثوانٍ معدودة.',
    'Inside the encoding pipeline delivering live glass-to-glass broadcasts.',
    'Canlı yayının kameradan ekrana saniyeler içinde ulaşma yolculuğu.',
    38, '/src/assets/images/studio_live_broadcast_1796992182505.jpg', 'dash', FALSE
  )
ON CONFLICT (id) DO NOTHING;

-- 10. Protected Licensed Media Sources (Server-only access via /api/v1/playback/authorize)
INSERT INTO media_sources (id, target_type, target_id, stream_type, stream_url, license_note, is_free_preview) VALUES
  ('channel_ch_streamx_news_intl', 'channel', 'ch_streamx_news_intl', 'hls', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', 'Mux / Blender CC-BY 3.0 Open Reference Stream', TRUE),
  ('channel_ch_bosphorus_doc', 'channel', 'ch_bosphorus_doc', 'dash', 'https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd', 'DASH-IF Official Open Reference Feed', FALSE),
  ('channel_ch_arabia_cinema', 'channel', 'ch_arabia_cinema', 'hls', 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8', 'Blender Foundation Sintel CC-BY 3.0', FALSE),
  ('channel_ch_levant_heritage', 'channel', 'ch_levant_heritage', 'hls', 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8', 'Apple Developer Reference HLS Feed', TRUE),
  ('channel_ch_gulf_sports_analysis', 'channel', 'ch_gulf_sports_analysis', 'dash', 'https://bitmovin-a.akamaihd.net/content/MI201109210084_1/mpds/f08e80da-bf1d-4e3d-8899-f0f6155f6efa.mpd', 'Bitmovin Open Reference DASH Stream', FALSE),
  ('channel_ch_cairo_classic', 'channel', 'ch_cairo_classic', 'hls', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', 'Mux Open Reference HLS Feed', FALSE),
  ('movie_title_desert_lantern', 'movie', 'title_desert_lantern', 'hls', 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8', 'Blender Foundation Sintel CC-BY 3.0', FALSE),
  ('movie_title_mediterranean_noir', 'movie', 'title_mediterranean_noir', 'dash', 'https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd', 'DASH-IF Open Reference Film', FALSE),
  ('movie_title_big_buck_family', 'movie', 'title_big_buck_family', 'hls', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', 'Blender Foundation CC-BY 3.0', TRUE),
  ('episode_ep_bh_s1e1', 'episode', 'ep_bh_s1e1', 'hls', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', 'StreamX Original Demo (CC)', TRUE),
  ('episode_ep_bh_s1e2', 'episode', 'ep_bh_s1e2', 'hls', 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8', 'StreamX Original Demo (CC)', FALSE),
  ('episode_ep_lc_s1e1', 'episode', 'ep_lc_s1e1', 'hls', 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8', 'Apple Developer Reference HLS Feed', TRUE),
  ('episode_ep_sa_s1e1', 'episode', 'ep_sa_s1e1', 'dash', 'https://bitmovin-a.akamaihd.net/content/MI201109210084_1/mpds/f08e80da-bf1d-4e3d-8899-f0f6155f6efa.mpd', 'Bitmovin Open Reference Stream', FALSE)
ON CONFLICT (id) DO NOTHING;
