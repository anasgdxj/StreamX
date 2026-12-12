import type { LanguageCode } from '../types/streamx';

export interface TranslationDict {
  brand: string;
  nav: {
    home: string;
    liveTv: string;
    sports: string;
    movies: string;
    series: string;
    plans: string;
    favorites: string;
  };
  actions: {
    signIn: string;
    signOut: string;
    watchNow: string;
    freePreview: string;
    subscribeToWatch: string;
    addFavorite: string;
    removeFavorite: string;
    searchPlaceholder: string;
    redeemCode: string;
    activateNow: string;
    manageAccount: string;
    removeDevice: string;
    markAllRead: string;
    close: string;
    save: string;
    cancel: string;
    details: string;
    back: string;
    retry: string;
  };
  hero: {
    featuredTag: string;
    subscriberBadge: string;
    freePreviewBadge: string;
    continueWatching: string;
    liveChannelsTitle: string;
    liveChannelsSubtitle: string;
    moviesTitle: string;
    latestMoviesTitle: string;
    seriesTitle: string;
    popularSeriesTitle: string;
    recentlyAddedTitle: string;
    browseByCountry: string;
    viewAll: string;
  };
  liveTv: {
    resumeLastChannel: string;
    nowPlaying: string;
    upNext: string;
    scheduleDisclaimer: string;
    statusOpenRef: string;
    statusLicensedDemo: string;
    statusLive: string;
    channelCount: string;
    prevChannel: string;
    nextChannel: string;
    allLiveCategories: string;
  };
  details: {
    movieTag: string;
    seriesTag: string;
    releaseYear: string;
    duration: string;
    originalLang: string;
    rating: string;
    cast: string;
    similarContent: string;
    seasons: string;
    playFirstEpisode: string;
    resumeWatching: string;
    loadError: string;
  };
  filters: {
    allCountries: string;
    allCategories: string;
    allFormats: string;
    allYears: string;
    allLanguages: string;
    sortFeatured: string;
    sortNewest: string;
    sortPopular: string;
    favoritesOnly: string;
    noResults: string;
    clearFilters: string;
    catalogError: string;
    retryLoad: string;
  };
  player: {
    liveBroadcast: string;
    adaptiveHls: string;
    adaptiveDash: string;
    qualityAuto: string;
    authorizedLabel: string;
    episodes: string;
    season: string;
    episode: string;
    licenseLabel: string;
    gateTitle: string;
    gateSignedOut: string;
    gateNeedPlan: string;
    playbackUnavailableTitle: string;
    playbackUnavailable: string;
    gateGoPlans: string;
    deviceLimitReached: string;
    play: string;
    pause: string;
    mute: string;
    unmute: string;
    fullscreen: string;
    exitFullscreen: string;
    speed: string;
    subtitles: string;
    subtitlesOff: string;
    audioTrack: string;
    audioDefault: string;
    nextEpisode: string;
    resumedFrom: string;
    offlineWarning: string;
    retryingStream: string;
    streamErrorTitle: string;
    retryStream: string;
    unsupportedFormat: string;
    media3Ready: string;
    keyboardHint: string;
  };
  account: {
    title: string;
    subscriptionTab: string;
    devicesTab: string;
    historyTab: string;
    notificationsTab: string;
    currentStatus: string;
    activePlan: string;
    noActivePlan: string;
    expiresOn: string;
    monthly: string;
    quarterly: string;
    annual: string;
    currencyLabel: string;
    activationHeading: string;
    activationPlaceholder: string;
    activationHint: string;
    activationSuccess: string;
    activationInvalid: string;
    cardCheckoutBtn: string;
    stripeNote: string;
    cancelSubBtn: string;
    devicesLimit: string;
    thisDevice: string;
    noDevices: string;
    noHistory: string;
    noNotifications: string;
    resumeAt: string;
    completedLabel: string;
    sessionsTitle: string;
    revokeSession: string;
    emailVerifiedBadge: string;
    emailUnverifiedBadge: string;
  };
  auth: {
    signInTab: string;
    registerTab: string;
    forgotTab: string;
    verifyTab: string;
    emailLabel: string;
    passwordLabel: string;
    displayNameLabel: string;
    tokenLabel: string;
    newPasswordLabel: string;
    submitSignIn: string;
    submitRegister: string;
    submitForgot: string;
    submitReset: string;
    submitVerifyEmail: string;
    continueGoogle: string;
    orDivider: string;
    registerSuccessVerify: string;
    verifySuccess: string;
    forgotSent: string;
    resetSuccess: string;
    accountLockedError: string;
    invalidCredsError: string;
  };
  admin: {
    title: string;
    restrictedTitle: string;
    restrictedBody: string;
    backHome: string;
    tabs: {
      overview: string;
      channels: string;
      titles: string;
      taxonomy: string;
      plans: string;
      codes: string;
      users: string;
      audit: string;
    };
    seedAction: string;
    seedDone: string;
  };
}

export const TRANSLATIONS: Record<LanguageCode, TranslationDict> = {
  ar: {
    brand: 'StreamX',
    nav: {
      home: 'الرئيسية',
      liveTv: 'البث المباشر',
      sports: 'المباريات',
      movies: 'الأفلام',
      series: 'المسلسلات',
      plans: 'الاشتراكات',
      favorites: 'المفضلة',
    },
    actions: {
      signIn: 'تسجيل الدخول',
      signOut: 'تسجيل الخروج',
      watchNow: 'شاهد الآن',
      freePreview: 'معاينة مجانية',
      subscribeToWatch: 'اشترك للمشاهدة',
      addFavorite: 'إضافة للمفضلة',
      removeFavorite: 'إزالة من المفضلة',
      searchPlaceholder: 'ابحث عن قناة، فيلم، أو مسلسل...',
      redeemCode: 'تفعيل بكود الاشتراك',
      activateNow: 'تفعيل الكود',
      manageAccount: 'الحساب والاشتراك',
      removeDevice: 'إلغاء ربط الجهاز',
      markAllRead: 'تحديد الكل كمقروء',
      close: 'إغلاق',
      save: 'حفظ',
      cancel: 'إلغاء',
      details: 'التفاصيل والحلقات',
      back: 'رجوع',
      retry: 'إعادة المحاولة',
    },
    hero: {
      featuredTag: 'اختيار StreamX المميز',
      subscriberBadge: 'حصري للمشتركين',
      freePreviewBadge: 'بث مفتوح مرخص',
      continueWatching: 'استكمال المشاهدة',
      liveChannelsTitle: 'القنوات التلفزيونية المباشرة',
      liveChannelsSubtitle: 'بث متكيف HLS و MPEG-DASH من مصادر مرخصة وتجريبية إقليمية',
      moviesTitle: 'مكتبة الأفلام',
      latestMoviesTitle: 'أحدث الأفلام',
      seriesTitle: 'المسلسلات الحصرية',
      popularSeriesTitle: 'المسلسلات الأكثر مشاهدة',
      recentlyAddedTitle: 'المحتوى المضاف حديثاً',
      browseByCountry: 'استكشف حسب الدولة والتصنيف',
      viewAll: 'عرض الكل',
    },
    liveTv: {
      resumeLastChannel: 'العودة لآخر قناة تمت مشاهدتها',
      nowPlaying: 'يُعرض الآن',
      upNext: 'التالي',
      scheduleDisclaimer: 'دليل برامج تجريبي · مصادر مرخصة مفتوحة',
      statusOpenRef: 'بث مرجعي مفتوح',
      statusLicensedDemo: 'بث تجريبي مرخص',
      statusLive: 'مباشر',
      channelCount: 'قناة متاحة',
      prevChannel: 'القناة السابقة',
      nextChannel: 'القناة التالية',
      allLiveCategories: 'كل التصنيفات',
    },
    details: {
      movieTag: 'فيلم',
      seriesTag: 'مسلسل',
      releaseYear: 'سنة الإنتاج',
      duration: 'المدة',
      originalLang: 'اللغة الأصلية',
      rating: 'التقييم',
      cast: 'فريق العمل',
      similarContent: 'أعمال مشابهة قد تعجبك',
      seasons: 'المواسم',
      playFirstEpisode: 'تشغيل الحلقة الأولى',
      resumeWatching: 'استكمال المشاهدة',
      loadError: 'تعذر تحميل تفاصيل العمل من الخادم.',
    },
    filters: {
      allCountries: 'جميع الدول',
      allCategories: 'جميع التصنيفات',
      allFormats: 'كل الصيغ',
      allYears: 'كل السنوات',
      allLanguages: 'كل اللغات',
      sortFeatured: 'المميز أولاً',
      sortNewest: 'الأحدث أولاً',
      sortPopular: 'الأكثر مشاهدة',
      favoritesOnly: 'المفضلة فقط',
      noResults: 'لا توجد نتائج مطابقة لخيارات البحث الحالية.',
      clearFilters: 'إعادة ضبط التصفية',
      catalogError: 'تعذر الاتصال بخادم الكتالوج حالياً.',
      retryLoad: 'إعادة تحميل الكتالوج',
    },
    player: {
      liveBroadcast: 'بث متكيف',
      adaptiveHls: 'HLS متكيف',
      adaptiveDash: 'MPEG-DASH متكيف',
      qualityAuto: 'الجودة: تلقائي',
      authorizedLabel: 'بث مصرّح',
      episodes: 'الحلقات',
      season: 'الموسم',
      episode: 'الحلقة',
      licenseLabel: 'صاحب الترخيص',
      gateTitle: 'محتوى محمي للمشتركين',
      gateSignedOut: 'سجّل الدخول بحسابك للتحقق من اشتراكك وتشغيل البث المرخص عبر أجهزتك.',
      gateNeedPlan: 'هذا المحتوى متاح للمشتركين الفعّالين. اختر باقة شهرية أو سنوية أو فعّل كود اشتراك للوصول الفوري.',
      playbackUnavailableTitle: 'التشغيل غير متاح حالياً',
      playbackUnavailable: 'تم إيقاف تشغيل المحتوى مؤقتاً لحماية روابط البث. سيصبح متاحاً بعد اكتمال تجهيز خدمة البث الآمن.',
      gateGoPlans: 'عرض الباقات وتفعيل الكود',
      deviceLimitReached: 'تم الوصول للحد الأقصى للأجهزة المرتبطة بباقتك. أزل جهازاً من إدارة الحساب للمتابعة.',
      play: 'تشغيل',
      pause: 'إيقاف مؤقت',
      mute: 'كتم الصوت',
      unmute: 'إلغاء كتم الصوت',
      fullscreen: 'ملء الشاشة',
      exitFullscreen: 'إنهاء ملء الشاشة',
      speed: 'السرعة',
      subtitles: 'الترجمة',
      subtitlesOff: 'إيقاف الترجمة',
      audioTrack: 'المسار الصوتي',
      audioDefault: 'الصوت الافتراضي',
      nextEpisode: 'الحلقة التالية',
      resumedFrom: 'تم الاستكمال من',
      offlineWarning: 'انقطع الاتصال بالإنترنت. بانتظار عودة الشبكة لإعادة تشغيل البث تلقائياً...',
      retryingStream: 'جاري إعادة الاتصال بالبث تلقائياً',
      streamErrorTitle: 'تعذر تحميل البث في الوقت الحالي',
      retryStream: 'إعادة المحاولة الآن',
      unsupportedFormat: 'متصفحك الحالي لا يدعم تشغيل صيغة البث المطلوبة عبر MSE/HLS.',
      media3Ready: 'متوافق مع عقد Android Media3 ExoPlayer',
      keyboardHint: 'Space تشغيل · ← → تقديم/تأخير · M كتم · F ملء الشاشة · N التالي',
    },
    account: {
      title: 'حسابي واشتراكي',
      subscriptionTab: 'الاشتراك والأكواد',
      devicesTab: 'الأجهزة المرتبطة',
      historyTab: 'سجل المشاهدة',
      notificationsTab: 'الإشعارات',
      currentStatus: 'حالة الاشتراك',
      activePlan: 'اشتراك نشط',
      noActivePlan: 'لا يوجد اشتراك نشط',
      expiresOn: 'ينتهي في',
      monthly: 'شهري',
      quarterly: 'ربع سنوي (3 أشهر)',
      annual: 'سنوي',
      currencyLabel: 'عملة العرض',
      activationHeading: 'هل لديك كود تفعيل؟',
      activationPlaceholder: 'أدخل كود التفعيل (مثال: SX-2026-...)',
      activationHint: 'يتم التحقق من الكود وتفعيله مباشرة على الخادم وقاعدة البيانات.',
      activationSuccess: 'تم تفعيل اشتراكك بنجاح وتحديث صلاحيات المشاهدة.',
      activationInvalid: 'الكود غير صالح أو مستخدم مسبقاً أو منتهي الصلاحية.',
      cardCheckoutBtn: 'الدفع الإلكتروني عبر Stripe',
      stripeNote: 'يتطلب الدفع بالبطاقة إعداد مفاتيح مزود الدفع Stripe على الخادم.',
      cancelSubBtn: 'إلغاء الاشتراك الحالي',
      devicesLimit: 'الأجهزة المسموح بها',
      thisDevice: 'هذا الجهاز',
      noDevices: 'لا توجد أجهزة مسجلة بعد.',
      noHistory: 'سجل المشاهدة فارغ حالياً.',
      noNotifications: 'لا توجد إشعارات جديدة.',
      resumeAt: 'استكمال عند',
      completedLabel: 'مكتمل',
      sessionsTitle: 'الجلسات النشطة',
      revokeSession: 'إنهاء الجلسة',
      emailVerifiedBadge: 'بريد موثق',
      emailUnverifiedBadge: 'بانتظار توثيق البريد',
    },
    auth: {
      signInTab: 'تسجيل الدخول',
      registerTab: 'إنشاء حساب',
      forgotTab: 'استعادة كلمة المرور',
      verifyTab: 'تأكيد البريد',
      emailLabel: 'البريد الإلكتروني',
      passwordLabel: 'كلمة المرور',
      displayNameLabel: 'الاسم الظاهر',
      tokenLabel: 'رمز التحقق',
      newPasswordLabel: 'كلمة المرور الجديدة',
      submitSignIn: 'دخول إلى StreamX',
      submitRegister: 'إنشاء الحساب',
      submitForgot: 'طلب رمز الاستعادة',
      submitReset: 'تعيين كلمة المرور الجديدة',
      submitVerifyEmail: 'تأكيد البريد الإلكتروني',
      continueGoogle: 'المتابعة عبر حساب Google',
      orDivider: 'أو',
      registerSuccessVerify: 'تم إنشاء الحساب. أدخل رمز التحقق لتأكيد بريدك الإلكتروني.',
      verifySuccess: 'تم تأكيد البريد الإلكتروني بنجاح. يمكنك تسجيل الدخول الآن.',
      forgotSent: 'إذا كان البريد مسجلاً، فتحقق من صندوق الوارد للحصول على رمز استعادة صالح لمدة 20 دقيقة.',
      resetSuccess: 'تم تحديث كلمة المرور وإنهاء الجلسات السابقة.',
      accountLockedError: 'تم قفل الحساب مؤقتاً لكثرة المحاولات الخاطئة. حاول لاحقاً أو استعد كلمة المرور.',
      invalidCredsError: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    },
    admin: {
      title: 'مركز إدارة StreamX',
      restrictedTitle: 'صفحة غير متاحة',
      restrictedBody: 'هذا المسار مخصص للإدارة المصرح لها فقط ولا يظهر للمستخدمين العامين.',
      backHome: 'العودة إلى الرئيسية',
      tabs: {
        overview: 'نظرة عامة',
        channels: 'القنوات المباشرة',
        titles: 'الأفلام والمسلسلات',
        taxonomy: 'الدول والتصنيفات',
        plans: 'الباقات والمدفوعات',
        codes: 'أكواد التفعيل',
        users: 'المستخدمون والصلاحيات',
        audit: 'سجل العمليات',
      },
      seedAction: 'تهيئة الكتالوج الأساسي في قاعدة البيانات',
      seedDone: 'تمت مزامنة الكتالوج والباقات بنجاح.',
    },
  },
  en: {
    brand: 'StreamX',
    nav: {
      home: 'Home',
      liveTv: 'Live TV',
      sports: 'Sports',
      movies: 'Movies',
      series: 'Series',
      plans: 'Subscriptions',
      favorites: 'Favorites',
    },
    actions: {
      signIn: 'Sign In',
      signOut: 'Sign Out',
      watchNow: 'Watch Now',
      freePreview: 'Free Preview',
      subscribeToWatch: 'Subscribe to Watch',
      addFavorite: 'Add to Favorites',
      removeFavorite: 'Remove Favorite',
      searchPlaceholder: 'Search channels, movies, or series...',
      redeemCode: 'Redeem Activation Code',
      activateNow: 'Activate Code',
      manageAccount: 'Account & Plan',
      removeDevice: 'Unlink Device',
      markAllRead: 'Mark All Read',
      close: 'Close',
      save: 'Save',
      cancel: 'Cancel',
      details: 'Details & Episodes',
      back: 'Back',
      retry: 'Retry',
    },
    hero: {
      featuredTag: 'StreamX Featured Premiere',
      subscriberBadge: 'Subscribers Only',
      freePreviewBadge: 'Licensed Open Stream',
      continueWatching: 'Continue Watching',
      liveChannelsTitle: 'Live Television Channels',
      liveChannelsSubtitle: 'Adaptive HLS and MPEG-DASH broadcasts across MENA, Turkey, and open-reference feeds',
      moviesTitle: 'Cinema Library',
      latestMoviesTitle: 'Latest Movies',
      seriesTitle: 'Original & Licensed Series',
      popularSeriesTitle: 'Most Watched Series',
      recentlyAddedTitle: 'Recently Added',
      browseByCountry: 'Browse by Country & Genre',
      viewAll: 'View All',
    },
    liveTv: {
      resumeLastChannel: 'Resume Last Watched Channel',
      nowPlaying: 'Now',
      upNext: 'Up Next',
      scheduleDisclaimer: 'Demo EPG Schedule · Licensed Open Reference Streams',
      statusOpenRef: 'Open Reference Stream',
      statusLicensedDemo: 'Licensed Demo Feed',
      statusLive: 'Live',
      channelCount: 'channels available',
      prevChannel: 'Prev Channel',
      nextChannel: 'Next Channel',
      allLiveCategories: 'All Genres',
    },
    details: {
      movieTag: 'Movie',
      seriesTag: 'Series',
      releaseYear: 'Release Year',
      duration: 'Duration',
      originalLang: 'Original Language',
      rating: 'Rating',
      cast: 'Cast & Credits',
      similarContent: 'Similar Titles',
      seasons: 'Seasons',
      playFirstEpisode: 'Play Episode 1',
      resumeWatching: 'Resume Watching',
      loadError: 'Unable to load title details from the server.',
    },
    filters: {
      allCountries: 'All Countries',
      allCategories: 'All Categories',
      allFormats: 'All Formats',
      allYears: 'All Years',
      allLanguages: 'All Languages',
      sortFeatured: 'Featured First',
      sortNewest: 'Newest First',
      sortPopular: 'Most Watched',
      favoritesOnly: 'Favorites Only',
      noResults: 'No titles or channels match your active filters.',
      clearFilters: 'Reset Filters',
      catalogError: 'Unable to reach the StreamX catalog server.',
      retryLoad: 'Retry Loading Catalog',
    },
    player: {
      liveBroadcast: 'Adaptive Stream',
      adaptiveHls: 'Adaptive HLS',
      adaptiveDash: 'Adaptive MPEG-DASH',
      qualityAuto: 'Quality: Auto',
      authorizedLabel: 'Authorized',
      episodes: 'Episodes',
      season: 'Season',
      episode: 'Episode',
      licenseLabel: 'Rights Holder',
      gateTitle: 'Subscriber Playback Gate',
      gateSignedOut: 'Sign in with your StreamX account to verify your plan and authorize this stream.',
      gateNeedPlan: 'This title requires an active subscription. Choose a monthly or annual plan or redeem an activation code.',
      playbackUnavailableTitle: 'Playback is temporarily unavailable',
      playbackUnavailable: 'Playback is temporarily disabled while secure streaming delivery is being configured. The content will be available once the protected streaming service is ready.',
      gateGoPlans: 'View Plans & Redeem Code',
      deviceLimitReached: 'Your account reached its linked device limit. Remove an older device in Account settings to continue.',
      play: 'Play',
      pause: 'Pause',
      mute: 'Mute',
      unmute: 'Unmute',
      fullscreen: 'Fullscreen',
      exitFullscreen: 'Exit Fullscreen',
      speed: 'Speed',
      subtitles: 'Subtitles',
      subtitlesOff: 'Subtitles Off',
      audioTrack: 'Audio Track',
      audioDefault: 'Default Audio',
      nextEpisode: 'Next Episode',
      resumedFrom: 'Resumed from',
      offlineWarning: 'Network connection lost. Waiting for connectivity to recover stream automatically...',
      retryingStream: 'Reconnecting stream automatically',
      streamErrorTitle: 'Unable to load media stream right now',
      retryStream: 'Retry Stream',
      unsupportedFormat: 'Your current browser does not support MSE playback for this stream format.',
      media3Ready: 'Android Media3 ExoPlayer Contract Ready',
      keyboardHint: 'Space Play/Pause · ← → Seek 10s · M Mute · F Fullscreen · N Next',
    },
    account: {
      title: 'Account & Subscription',
      subscriptionTab: 'Plan & Codes',
      devicesTab: 'Linked Devices',
      historyTab: 'Watch History',
      notificationsTab: 'Notifications',
      currentStatus: 'Subscription Status',
      activePlan: 'Active Subscription',
      noActivePlan: 'No Active Plan',
      expiresOn: 'Expires on',
      monthly: 'Monthly',
      quarterly: 'Quarterly (3 Mo)',
      annual: 'Annual',
      currencyLabel: 'Display Currency',
      activationHeading: 'Have an Activation Code?',
      activationPlaceholder: 'Enter code (e.g. SX-2026-...)',
      activationHint: 'Codes are hashed and verified atomically on the backend PostgreSQL database.',
      activationSuccess: 'Subscription activated and playback permissions updated.',
      activationInvalid: 'Activation code is invalid, already used, or revoked.',
      cardCheckoutBtn: 'Pay with Card via Stripe',
      stripeNote: 'Card payments require Stripe server credentials configured in environment variables.',
      cancelSubBtn: 'Cancel Active Subscription',
      devicesLimit: 'Allowed Devices',
      thisDevice: 'Current Device',
      noDevices: 'No devices linked yet.',
      noHistory: 'Your watch history is empty.',
      noNotifications: 'No notifications yet.',
      resumeAt: 'Resume at',
      completedLabel: 'Completed',
      sessionsTitle: 'Active Sessions',
      revokeSession: 'Revoke Session',
      emailVerifiedBadge: 'Email Verified',
      emailUnverifiedBadge: 'Unverified Email',
    },
    auth: {
      signInTab: 'Sign In',
      registerTab: 'Create Account',
      forgotTab: 'Reset Password',
      verifyTab: 'Verify Email',
      emailLabel: 'Email Address',
      passwordLabel: 'Password',
      displayNameLabel: 'Display Name',
      tokenLabel: 'Verification / Reset Token',
      newPasswordLabel: 'New Password',
      submitSignIn: 'Sign In to StreamX',
      submitRegister: 'Create Account',
      submitForgot: 'Request Reset Token',
      submitReset: 'Set New Password',
      submitVerifyEmail: 'Verify Email Address',
      continueGoogle: 'Continue with Google',
      orDivider: 'or',
      registerSuccessVerify: 'Account created. Enter the verification token to confirm your email.',
      verifySuccess: 'Email verified successfully. You can sign in now.',
      forgotSent: 'If the email is registered, check your inbox for a password reset code valid for 20 minutes.',
      resetSuccess: 'Password updated and previous sessions revoked.',
      accountLockedError: 'Account temporarily locked after too many failed attempts. Try later or reset password.',
      invalidCredsError: 'Invalid email or password.',
    },
    admin: {
      title: 'StreamX Admin Console',
      restrictedTitle: 'Access Restricted',
      restrictedBody: 'This administrative workspace is isolated from public visitors and standard members.',
      backHome: 'Return to StreamX',
      tabs: {
        overview: 'Overview',
        channels: 'Live Channels',
        titles: 'Movies & Series',
        taxonomy: 'Countries & Categories',
        plans: 'Plans & Billing',
        codes: 'Activation Codes',
        users: 'Users & Roles',
        audit: 'Audit Logs',
      },
      seedAction: 'Sync Initial Catalog to Database',
      seedDone: 'Catalog and plans synced to Firestore.',
    },
  },
  tr: {
    brand: 'StreamX',
    nav: {
      home: 'Ana Sayfa',
      liveTv: 'Canlı TV',
      sports: 'Spor',
      movies: 'Filmler',
      series: 'Diziler',
      plans: 'Abonelikler',
      favorites: 'Favoriler',
    },
    actions: {
      signIn: 'Giriş Yap',
      signOut: 'Çıkış Yap',
      watchNow: 'Şimdi İzle',
      freePreview: 'Ücretsiz Önizleme',
      subscribeToWatch: 'İzlemek İçin Abone Ol',
      addFavorite: 'Favorilere Ekle',
      removeFavorite: 'Favoriden Çıkar',
      searchPlaceholder: 'Kanal, film veya dizi ara...',
      redeemCode: 'Aktivasyon Kodu Kullan',
      activateNow: 'Kodu Etkinleştir',
      manageAccount: 'Hesap ve Plan',
      removeDevice: 'Cihazı Kaldır',
      markAllRead: 'Tümünü Okundu Say',
      close: 'Kapat',
      save: 'Kaydet',
      cancel: 'İptal',
      details: 'Detaylar ve Bölümler',
      back: 'Geri Dön',
      retry: 'Tekrar Dene',
    },
    hero: {
      featuredTag: 'StreamX Seçkisi',
      subscriberBadge: 'Abonelere Özel',
      freePreviewBadge: 'Lisanslı Açık Yayın',
      continueWatching: 'İzlemeye Devam Et',
      liveChannelsTitle: 'Canlı Televizyon Kanalları',
      liveChannelsSubtitle: 'Türkiye, Orta Doğu ve açık referans kaynaklarında uyarlanabilir HLS & MPEG-DASH',
      moviesTitle: 'Sinema Arşivi',
      latestMoviesTitle: 'En Yeni Filmler',
      seriesTitle: 'Özel ve Lisanslı Diziler',
      popularSeriesTitle: 'En Çok İzlenen Diziler',
      recentlyAddedTitle: 'Son Eklenenler',
      browseByCountry: 'Ülke ve Türe Göre Keşfet',
      viewAll: 'Tümünü Gör',
    },
    liveTv: {
      resumeLastChannel: 'Son İzlenen Kanala Dön',
      nowPlaying: 'Şimdi',
      upNext: 'Sonraki',
      scheduleDisclaimer: 'Demo EPG Rehberi · Lisanslı Açık Referans Yayınları',
      statusOpenRef: 'Açık Referans Yayını',
      statusLicensedDemo: 'Lisanslı Demo Yayın',
      statusLive: 'Canlı',
      channelCount: 'kanal mevcut',
      prevChannel: 'Önceki Kanal',
      nextChannel: 'Sonraki Kanal',
      allLiveCategories: 'Tüm Türler',
    },
    details: {
      movieTag: 'Film',
      seriesTag: 'Dizi',
      releaseYear: 'Yıl',
      duration: 'Süre',
      originalLang: 'Orijinal Dil',
      rating: 'Puan',
      cast: 'Oyuncular',
      similarContent: 'Benzer İçerikler',
      seasons: 'Sezonlar',
      playFirstEpisode: '1. Bölümü Oynat',
      resumeWatching: 'İzlemeye Devam Et',
      loadError: 'İçerik detayları sunucudan yüklenemedi.',
    },
    filters: {
      allCountries: 'Tüm Ülkeler',
      allCategories: 'Tüm Kategoriler',
      allFormats: 'Tüm Formatlar',
      allYears: 'Tüm Yıllar',
      allLanguages: 'Tüm Diller',
      sortFeatured: 'Öne Çıkanlar',
      sortNewest: 'En Yeniler',
      sortPopular: 'En Çok İzlenen',
      favoritesOnly: 'Sadece Favoriler',
      noResults: 'Seçili filtrelere uygun içerik bulunamadı.',
      clearFilters: 'Filtreleri Sıfırla',
      catalogError: 'StreamX katalog sunucusuna şu anda ulaşılamıyor.',
      retryLoad: 'Kataloğu Tekrar Yükle',
    },
    player: {
      liveBroadcast: 'Uyarlanabilir Yayın',
      adaptiveHls: 'Uyarlanabilir HLS',
      adaptiveDash: 'Uyarlanabilir MPEG-DASH',
      qualityAuto: 'Kalite: Otomatik',
      authorizedLabel: 'Yetkilendirildi',
      episodes: 'Bölümler',
      season: 'Sezon',
      episode: 'Bölüm',
      licenseLabel: 'Lisans Sahibi',
      gateTitle: 'Abone Doğrulama Kapısı',
      gateSignedOut: 'Lisanslı yayını yetkilendirmek ve cihazlarınızı yönetmek için hesabınıza giriş yapın.',
      gateNeedPlan: 'Bu içerik aktif abonelik gerektirir. Aylık/yıllık bir plan seçin veya aktivasyon kodu girin.',
      playbackUnavailableTitle: 'Oynatma şu anda kullanılamıyor',
      playbackUnavailable: 'Güvenli yayın teslimatı yapılandırılırken oynatma geçici olarak devre dışı bırakıldı. Korumalı yayın hizmeti hazır olduğunda içerik kullanılabilir olacak.',
      gateGoPlans: 'Planları Gör ve Kod Kullan',
      deviceLimitReached: 'Hesabınız izin verilen maksimum cihaz sınırına ulaştı. Devam etmek için hesap ayarlarından bir cihazı kaldırın.',
      play: 'Oynat',
      pause: 'Duraklat',
      mute: 'Sessize Al',
      unmute: 'Sesi Aç',
      fullscreen: 'Tam Ekran',
      exitFullscreen: 'Tam Ekrandan Çık',
      speed: 'Hız',
      subtitles: 'Altyazı',
      subtitlesOff: 'Altyazı Kapalı',
      audioTrack: 'Ses Kanalı',
      audioDefault: 'Varsayılan Ses',
      nextEpisode: 'Sonraki Bölüm',
      resumedFrom: 'Kaldığı yerden devam',
      offlineWarning: 'İnternet bağlantısı kesildi. Bağlantı geri geldiğinde yayın otomatik devam edecek...',
      retryingStream: 'Yayın otomatik olarak yeniden bağlanıyor',
      streamErrorTitle: 'Yayın şu anda yüklenemiyor',
      retryStream: 'Tekrar Dene',
      unsupportedFormat: 'Mevcut tarayıcınız bu akış formatı için MSE oynatmayı desteklemiyor.',
      media3Ready: 'Android Media3 ExoPlayer Sözleşmesi Hazır',
      keyboardHint: 'Space Oynat/Duraklat · ← → 10sn Sar · M Sessiz · F Tam Ekran · N Sonraki',
    },
    account: {
      title: 'Hesap ve Abonelik',
      subscriptionTab: 'Plan ve Kodlar',
      devicesTab: 'Bağlı Cihazlar',
      historyTab: 'İzleme Geçmişi',
      notificationsTab: 'Bildirimler',
      currentStatus: 'Abonelik Durumu',
      activePlan: 'Aktif Abonelik',
      noActivePlan: 'Aktif Plan Yok',
      expiresOn: 'Bitiş Tarihi',
      monthly: 'Aylık',
      quarterly: '3 Aylık',
      annual: 'Yıllık',
      currencyLabel: 'Para Birimi',
      activationHeading: 'Aktivasyon Kodunuz Var mı?',
      activationPlaceholder: 'Kodu girin (örn: SX-2026-...)',
      activationHint: 'Kodlar sunucuda ve PostgreSQL veritabanında atomik olarak doğrulanır.',
      activationSuccess: 'Aboneliğiniz etkinleştirildi ve izleme yetkileri güncellendi.',
      activationInvalid: 'Aktivasyon kodu geçersiz, kullanılmış veya iptal edilmiş.',
      cardCheckoutBtn: 'Stripe ile Kartla Öde',
      stripeNote: 'Kartlı ödemeler için sunucu ortam değişkenlerinde Stripe anahtarları tanımlanmalıdır.',
      cancelSubBtn: 'Aktif Aboneliği İptal Et',
      devicesLimit: 'İzin Verilen Cihazlar',
      thisDevice: 'Bu Cihaz',
      noDevices: 'Henüz bağlı cihaz yok.',
      noHistory: 'İzleme geçmişiniz boş.',
      noNotifications: 'Yeni bildirim yok.',
      resumeAt: 'Kaldığınız yer',
      completedLabel: 'Tamamlandı',
      sessionsTitle: 'Aktif Oturumlar',
      revokeSession: 'Oturumu Sonlandır',
      emailVerifiedBadge: 'E-posta Doğrulandı',
      emailUnverifiedBadge: 'Doğrulama Bekliyor',
    },
    auth: {
      signInTab: 'Giriş Yap',
      registerTab: 'Hesap Oluştur',
      forgotTab: 'Şifre Sıfırla',
      verifyTab: 'E-posta Doğrula',
      emailLabel: 'E-posta Adresi',
      passwordLabel: 'Şifre',
      displayNameLabel: 'Görünen Ad',
      tokenLabel: 'Doğrulama / Sıfırlama Kodu',
      newPasswordLabel: 'Yeni Şifre',
      submitSignIn: 'StreamX’e Giriş Yap',
      submitRegister: 'Hesap Oluştur',
      submitForgot: 'Sıfırlama Kodu İste',
      submitReset: 'Yeni Şifreyi Kaydet',
      submitVerifyEmail: 'E-postayı Doğrula',
      continueGoogle: 'Google ile Devam Et',
      orDivider: 'veya',
      registerSuccessVerify: 'Hesap oluşturuldu. E-postanızı onaylamak için doğrulama kodunu girin.',
      verifySuccess: 'E-posta başarıyla doğrulandı. Şimdi giriş yapabilirsiniz.',
      forgotSent: 'E-posta kayıtlıysa, 20 dakika geçerli şifre sıfırlama kodu için gelen kutunuzu kontrol edin.',
      resetSuccess: 'Şifre güncellendi ve önceki oturumlar sonlandırıldı.',
      accountLockedError: 'Çok fazla hatalı deneme nedeniyle hesap geçici olarak kilitlendi.',
      invalidCredsError: 'E-posta veya şifre hatalı.',
    },
    admin: {
      title: 'StreamX Yönetim Konsolu',
      restrictedTitle: 'Erişim Kısıtlı',
      restrictedBody: 'Bu yönetim alanı ziyaretçilerden ve standart kullanıcılardan tamamen ayrılmıştır.',
      backHome: 'Ana Sayfaya Dön',
      tabs: {
        overview: 'Genel Bakış',
        channels: 'Canlı Kanallar',
        titles: 'Filmler ve Diziler',
        taxonomy: 'Ülkeler ve Kategoriler',
        plans: 'Planlar ve Ödemeler',
        codes: 'Aktivasyon Kodları',
        users: 'Kullanıcılar ve Roller',
        audit: 'Denetim Günlüğü',
      },
      seedAction: 'Temel Kataloğu Veritabanına Aktar',
      seedDone: 'Katalog ve planlar başarıyla eşitlendi.',
    },
  },
};
