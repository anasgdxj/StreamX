import { ArrowLeft, Mail, ShieldCheck, FileText, Headset } from 'lucide-react';
import { useApp } from '../context/AppContext';

export type LegalPageKind = 'privacy' | 'terms' | 'contact';

const copy = {
  ar: {
    back: 'العودة إلى StreamX',
    privacy: {
      eyebrow: 'الخصوصية والبيانات',
      title: 'سياسة الخصوصية',
      updated: 'آخر تحديث: 11 ديسمبر 2026',
      intro: 'توضح هذه السياسة البيانات التي تعالجها StreamX عند إنشاء حساب أو استخدام خدمات المنصة، ولماذا نحتاج إليها وكيف يمكنك التحكم بها.',
      sections: [
        ['1. من يشغّل الخدمة؟', 'تُدار StreamX حاليًا بواسطة مطوّر مستقل. للاستفسارات المتعلقة بالخصوصية أو طلبات البيانات، تواصل عبر anasgdxj@gmail.com. لا تمثل هذه الصفحة بديلاً عن استكمال الاسم القانوني والعنوان وبيانات المشغّل المطلوبة قبل إطلاق خدمة مدفوعة.'],
        ['2. البيانات التي نعالجها', 'قد نعالج عنوان البريد الإلكتروني، ومعرّف حساب Firebase عند استخدام تسجيل الدخول عبر Google، والاسم المعروض، وحالة التحقق من البريد، واللغة والعملة المفضّلتين. وعند استخدام الحساب، قد نعالج الأجهزة المسجّلة واسم الجهاز والمنصة وعنوان IP لأغراض الأمان وإدارة حدود الأجهزة، والعناصر المفضّلة وسجل المشاهدة وتقدم التشغيل والإشعارات والاشتراكات ورموز التفعيل.'],
        ['3. لماذا نستخدم البيانات؟', 'نستخدم البيانات لإنشاء الحساب وتأمينه، والتحقق من الهوية والبريد، وتقديم المفضّلة وسجل المشاهدة ومزامنة تجربة الحساب، وإدارة الاشتراكات والأجهزة، واكتشاف إساءة الاستخدام والاستجابة لطلبات الدعم والالتزامات القانونية.'],
        ['4. تسجيل الدخول ومقدمو الخدمة', 'يمكن أن يتم تسجيل الدخول عبر Firebase Authentication وGoogle، كما قد يتاح التسجيل بالبريد الإلكتروني وكلمة المرور بحسب إعدادات الخدمة. تُستخدم خدمات الاستضافة وقاعدة البيانات والبريد الإلكتروني اللازمة لتشغيل المنصة. لا نبيع البيانات الشخصية.'],
        ['5. الجلسات والتخزين', 'يُحتفظ برمز جلسة StreamX في ذاكرة التطبيق أثناء الاستخدام ولا يُخزّن في localStorage أو sessionStorage بحسب تنفيذ العميل الحالي. قد تستخدم خدمات الطرف الثالث تقنيات ضرورية للمصادقة والحماية.'],
        ['6. الدفع والاشتراكات', 'بوابة الدفع غير مفعّلة حاليًا في بيئة المعاينة. إذا فُعّلت المدفوعات مستقبلًا، فسيتم توضيح مزود الدفع والبيانات التي يعالجها وشروط السعر والتجديد والإلغاء والاسترداد قبل إتمام الشراء. لا ترسل بيانات بطاقتك عبر البريد الإلكتروني.'],
        ['7. مدة الاحتفاظ والحذف', 'نحتفظ بالبيانات ما دامت لازمة لتقديم الحساب والخدمة أو للوفاء بالمتطلبات القانونية والأمنية. يمكنك طلب الوصول إلى بيانات حسابك أو تصحيحها أو حذفها عبر البريد أدناه. قد نحتاج إلى التحقق من ملكية الحساب، وقد نحتفظ بسجلات محدودة عندما يفرض القانون ذلك أو لحماية الخدمة.'],
        ['8. حقوقك وأمن البيانات', 'بحسب القوانين المنطبقة، قد يكون لك حق الوصول والتصحيح والحذف والاعتراض وتقييد المعالجة ونقل البيانات. نستخدم ضوابط وصول وتحقق من الهوية وتدابير تقنية وتنظيمية لحماية البيانات، لكن لا توجد وسيلة نقل أو تخزين آمنة بصورة مطلقة.'],
        ['9. الأطفال والتغييرات', 'الخدمة ليست موجّهة للأطفال دون السن القانوني دون إشراف ولي الأمر. قد نحدّث هذه السياسة عند تغير الخدمة أو المتطلبات القانونية، وسننشر تاريخ التحديث على هذه الصفحة.'],
      ],
      contact: 'لطلبات الخصوصية:'
    },
    terms: {
      eyebrow: 'قواعد الاستخدام',
      title: 'شروط الاستخدام',
      updated: 'آخر تحديث: 11 ديسمبر 2026',
      intro: 'باستخدام StreamX فإنك توافق على هذه الشروط. إذا لم توافق عليها، فتوقف عن استخدام الخدمة.',
      sections: [
        ['1. طبيعة الخدمة', 'توفر StreamX واجهة لاكتشاف المحتوى وإدارة الحسابات والاشتراكات وتشغيل القنوات والأفلام والمسلسلات عندما تكون المصادر متاحة ومصرحًا بتوزيعها. قد تختلف الإتاحة حسب البلد والجهاز وحقوق التوزيع.'],
        ['2. الحساب والأمان', 'قد يلزم إنشاء حساب والتحقق من البريد. أنت مسؤول عن الحفاظ على سرية بيانات الدخول وعن الأنشطة التي تتم عبر حسابك. أخبرنا فورًا إذا اشتبهت في وصول غير مصرح به. يجوز تعليق الحساب عند الاشتباه بالاحتيال أو إساءة الاستخدام أو مخالفة الشروط.'],
        ['3. الاستخدام المسموح', 'استخدم الخدمة استخدامًا قانونيًا وشخصيًا وفق الخطة المعروضة. يُمنع التحايل على قيود الوصول أو حدود الأجهزة، أو استخراج المحتوى أو إعادة بثه أو توزيعه أو تسجيله أو بيعه دون إذن مكتوب من صاحب الحقوق، أو تعطيل أمن المنصة أو محاولة الوصول غير المصرح به.'],
        ['4. المحتوى وحقوق الملكية', 'تظل حقوق المحتوى والعلامات والبرمجيات لأصحابها. لا يمنحك الاشتراك ملكية المحتوى ولا حق إعادة توزيعه. قد نزيل محتوى أو نوقف مصدرًا عند انتهاء الترخيص أو وجود مطالبة حقوقية.'],
        ['5. الخطط والدفع', 'تُعرض الأسعار والعملة والمدة وحدود الأجهزة قبل الشراء. لا تُعد أي خطة مدفوعة متاحة حتى تُفعّل بوابة الدفع وتظهر شروط الشراء بوضوح. لا تعتبر بيانات المعاينة أو رموز الاختبار عملية شراء حقيقية.'],
        ['6. الإلغاء والاسترداد', 'يمكن إلغاء الاشتراك من الحساب عندما تكون ميزة الإلغاء متاحة. يوقف الإلغاء التجديد المستقبلي ولا يعني تلقائيًا استرداد مبالغ سبق دفعها. تُعالج طلبات الاسترداد وفق شروط البيع المعروضة عند الشراء والقوانين الإلزامية المطبقة، ولا تنتقص هذه الشروط من حقوق المستهلك التي لا يجوز التنازل عنها. تواصل معنا قبل أي نزاع دفع.'],
        ['7. التوفر والتعديلات', 'قد تتوقف بعض القنوات أو العناوين بسبب الصيانة أو الاتصال أو تغير حقوق التوزيع أو متطلبات الجهات المختصة. نسعى إلى استمرارية الخدمة لكننا لا نضمن توفر كل عنوان أو بث دون انقطاع.'],
        ['8. حدود المسؤولية', 'إلى الحد الذي يسمح به القانون، لا نتحمل الأضرار الناشئة عن استخدام غير مشروع أو جهاز أو اتصال خارج سيطرتنا أو انقطاع مزود خارجي. لا تستبعد هذه الشروط المسؤولية التي لا يجوز استبعادها قانونًا.'],
        ['9. التواصل والتغييرات', 'يمكن تحديث الشروط عند تغير الخدمة أو المتطلبات القانونية. استمرارك في الاستخدام بعد نشر التحديث يعني قبول الشروط المعدلة بالقدر الذي يسمح به القانون. للاستفسارات: anasgdxj@gmail.com.'],
      ],
    },
    contact: {
      eyebrow: 'نحن هنا للمساعدة',
      title: 'الدعم والتواصل',
      updated: 'يُرجى تضمين بريد حسابك ووصف المشكلة دون إرسال كلمة المرور أو بيانات البطاقة.',
      intro: 'للمساعدة في الحساب أو الاشتراك أو مشكلة تشغيل، تواصل معنا عبر البريد الإلكتروني.',
      sections: [
        ['دعم الحساب', 'مشكلات تسجيل الدخول، التحقق من البريد، الأجهزة المرتبطة، أو طلبات الوصول إلى البيانات.'],
        ['الاشتراكات والفوترة', 'استفسارات الخطط أو الإلغاء أو طلبات الاسترداد. لا توجد مدفوعات مفعّلة في المعاينة الحالية.'],
        ['بلاغات المحتوى والحقوق', 'أرسل رابط العنوان أو القناة وتفاصيل حقك أو سبب البلاغ حتى نتمكن من مراجعته.'],
      ],
    },
  },
  en: {
    back: 'Back to StreamX',
    privacy: {
      eyebrow: 'Privacy & data',
      title: 'Privacy Policy',
      updated: 'Last updated: December 11, 2026',
      intro: 'This policy explains what information StreamX processes when you create an account or use the platform, why it is needed, and how to exercise your choices.',
      sections: [
        ['1. Service operator', 'StreamX is currently operated by an independent developer. For privacy questions or data requests, contact anasgdxj@gmail.com. This page does not replace the legal operator name, address, and business disclosures that must be completed before a paid launch.'],
        ['2. Information we process', 'We may process your email address, Firebase account identifier when you use Google sign-in, display name, email-verification status, and preferred language and currency. Account use may also involve registered devices and device names/platforms, IP address for security and device-limit enforcement, favorites, watch history and playback progress, notifications, subscriptions, and activation codes.'],
        ['3. Purposes', 'We use information to create and secure accounts, verify identity and email, provide favorites and watch history, synchronize account features, manage subscriptions and devices, prevent abuse, respond to support requests, and meet legal obligations.'],
        ['4. Authentication and service providers', 'Sign-in may use Firebase Authentication and Google. Email/password registration may also be available depending on service settings. Hosting, database, and email providers are used as needed to operate the platform. We do not sell personal data.'],
        ['5. Sessions and storage', 'The current client implementation keeps the StreamX session token in application memory and does not store it in localStorage or sessionStorage. Third-party services may use technologies necessary for authentication and security.'],
        ['6. Payments and subscriptions', 'Payment processing is not currently enabled in the preview environment. If payments are enabled later, the payment provider, data it processes, pricing, renewal, cancellation, and refund terms will be disclosed before checkout. Never email your payment-card details.'],
        ['7. Retention and deletion', 'We retain information while it is needed to provide the account and service or to meet legal and security requirements. You may request access, correction, or deletion by emailing us below. We may verify account ownership and retain limited records where legally required or necessary to protect the service.'],
        ['8. Your rights and security', 'Depending on applicable law, you may have rights to access, correct, delete, object to, restrict, or receive a copy of your data. We use access controls, identity verification, and technical and organizational safeguards, but no transmission or storage method is completely secure.'],
        ['9. Children and updates', 'The service is not directed to children below the applicable age without parental supervision. We may update this policy as the service or legal requirements change; the revision date will appear on this page.'],
      ],
      contact: 'Privacy requests:'
    },
    terms: {
      eyebrow: 'Platform rules',
      title: 'Terms of Service',
      updated: 'Last updated: December 11, 2026',
      intro: 'By using StreamX, you agree to these terms. If you do not agree, stop using the service.',
      sections: [
        ['1. Service description', 'StreamX provides an interface to discover content, manage accounts and subscriptions, and play channels, movies, and series when sources are available and authorized for distribution. Availability may vary by country, device, and distribution rights.'],
        ['2. Accounts and security', 'An account and email verification may be required. You are responsible for protecting your sign-in credentials and activity under your account. Notify us promptly about suspected unauthorized access. Accounts may be suspended for suspected fraud, abuse, or violations.'],
        ['3. Acceptable use', 'Use the service lawfully and personally under the plan shown. You must not bypass access or device limits, extract, rebroadcast, distribute, record, or sell content without written permission from its rights holder, interfere with platform security, or attempt unauthorized access.'],
        ['4. Content and intellectual property', 'Content, trademarks, and software remain the property of their respective owners. A subscription does not transfer ownership or redistribution rights. Content or a source may be removed when a license expires or a rights complaint is received.'],
        ['5. Plans and payment', 'Prices, currency, duration, and device limits will be shown before purchase. A paid plan is not available until payment processing is enabled and purchase terms are clearly displayed. Preview data and test vouchers are not real purchases.'],
        ['6. Cancellation and refunds', 'You may cancel a subscription from your account when cancellation is available. Cancellation stops future renewal and does not automatically refund amounts already paid. Refund requests are handled under the sale terms shown at checkout and mandatory applicable law. Nothing here waives non-waivable consumer rights. Contact us before initiating a payment dispute.'],
        ['7. Availability and changes', 'Channels or titles may become unavailable due to maintenance, connectivity, distribution-right changes, or regulatory requirements. We aim for continuity but do not guarantee every title or uninterrupted playback.'],
        ['8. Liability', 'To the extent permitted by law, we are not responsible for harm caused by unlawful use, devices or connections outside our control, or third-party outages. Nothing excludes liability that cannot legally be excluded.'],
        ['9. Contact and updates', 'Terms may change as the service or legal requirements evolve. Continued use after an update constitutes acceptance only to the extent permitted by law. Contact: anasgdxj@gmail.com.'],
      ],
    },
    contact: {
      eyebrow: 'We are here to help',
      title: 'Support & Contact',
      updated: 'Include your account email and a description of the issue. Never send your password or payment-card details.',
      intro: 'For help with your account, subscription, or playback issue, contact us by email.',
      sections: [
        ['Account support', 'Sign-in, email verification, linked devices, or personal-data requests.'],
        ['Subscriptions and billing', 'Plan questions, cancellation, or refund requests. Payments are not enabled in the current preview.'],
        ['Content and rights reports', 'Send the title or channel link and details of your rights or concern so it can be reviewed.'],
      ],
    },
  },
  tr: {
    back: "StreamX'e dön",
    privacy: {
      eyebrow: 'Gizlilik ve veriler',
      title: 'Gizlilik Politikası',
      updated: 'Son güncelleme: 11 Aralık 2026',
      intro: 'Bu politika, hesap oluştururken veya platformu kullanırken StreamX tarafından hangi bilgilerin işlendiğini, neden gerekli olduğunu ve haklarınızı açıklar.',
      sections: [
        ['1. Hizmet sağlayıcı', 'StreamX şu anda bağımsız bir geliştirici tarafından işletilmektedir. Gizlilik ve veri talepleri için anasgdxj@gmail.com adresine yazın. Ücretli lansmandan önce yasal işletmeci adı, adresi ve gerekli ticari açıklamalar ayrıca tamamlanmalıdır.'],
        ['2. İşlenen bilgiler', 'E-posta adresiniz, Google ile girişte Firebase hesap kimliğiniz, görünen adınız, e-posta doğrulama durumunuz, tercih ettiğiniz dil ve para birimi işlenebilir. Hesap kullanımı; kayıtlı cihazları, cihaz adı/platformunu, güvenlik ve cihaz sınırı için IP adresini, favorileri, izleme geçmişi ve oynatma ilerlemesini, bildirimleri, abonelikleri ve aktivasyon kodlarını da içerebilir.'],
        ['3. Kullanım amaçları', 'Bilgileri hesap oluşturma ve güvenliği, kimlik ve e-posta doğrulama, favoriler ve izleme geçmişi, hesap özelliklerinin eşitlenmesi, abonelik ve cihaz yönetimi, kötüye kullanımın önlenmesi, destek talepleri ve yasal yükümlülükler için kullanırız.'],
        ['4. Kimlik doğrulama ve hizmet sağlayıcılar', 'Girişte Firebase Authentication ve Google kullanılabilir. Ayarlara bağlı olarak e-posta/şifre kaydı da sunulabilir. Platformun işletilmesi için barındırma, veritabanı ve e-posta sağlayıcılarından yararlanılır. Kişisel verileri satmayız.'],
        ['5. Oturumlar ve depolama', 'Mevcut istemci uygulaması StreamX oturum belirtecini uygulama belleğinde tutar; localStorage veya sessionStorage içine kaydetmez. Üçüncü taraf hizmetler kimlik doğrulama ve güvenlik için gerekli teknolojileri kullanabilir.'],
        ['6. Ödeme ve abonelikler', 'Ödeme işlemleri şu anda önizleme ortamında etkin değildir. Ödemeler ileride etkinleştirilirse ödeme sağlayıcısı, işlediği veriler, fiyat, yenileme, iptal ve iade koşulları ödeme öncesinde açıklanacaktır. Kart bilgilerinizi e-posta ile göndermeyin.'],
        ['7. Saklama ve silme', 'Bilgileri hesabı ve hizmeti sunmak veya yasal ve güvenlik gerekliliklerini karşılamak için gerekli olduğu sürece saklarız. Erişim, düzeltme veya silme talebinizi e-posta ile iletebilirsiniz. Hesap sahipliğini doğrulayabilir ve yasaların gerektirdiği sınırlı kayıtları saklayabiliriz.'],
        ['8. Haklarınız ve güvenlik', 'Uygulanan hukuka bağlı olarak erişim, düzeltme, silme, itiraz, işlemeyi kısıtlama ve veri kopyası alma haklarınız olabilir. Erişim kontrolleri ve teknik/organizasyonel önlemler kullanırız; ancak hiçbir aktarım veya depolama yöntemi tamamen güvenli değildir.'],
        ['9. Çocuklar ve güncellemeler', 'Hizmet, veli gözetimi olmadan yasal yaşın altındaki çocuklara yönelik değildir. Politika değişiklikleri bu sayfada güncelleme tarihiyle yayımlanır.'],
      ],
      contact: 'Gizlilik talepleri:'
    },
    terms: {
      eyebrow: 'Platform kuralları',
      title: 'Kullanım Koşulları',
      updated: 'Son güncelleme: 11 Aralık 2026',
      intro: 'StreamX kullanarak bu koşulları kabul etmiş olursunuz. Kabul etmiyorsanız hizmeti kullanmayı bırakın.',
      sections: [
        ['1. Hizmetin kapsamı', 'StreamX; dağıtım izni bulunan kaynaklar mevcut olduğunda kanalların, filmlerin ve dizilerin keşfi, hesap ve abonelik yönetimi ve oynatımı için bir arayüz sağlar. Kullanılabilirlik ülkeye, cihaza ve dağıtım haklarına göre değişebilir.'],
        ['2. Hesap ve güvenlik', 'Hesap ve e-posta doğrulaması gerekebilir. Giriş bilgilerinizin ve hesabınızdaki işlemlerin güvenliğinden siz sorumlusunuz. Yetkisiz erişim şüphesini bize bildirin. Dolandırıcılık, kötüye kullanım veya ihlal şüphesinde hesap askıya alınabilir.'],
        ['3. İzin verilen kullanım', 'Hizmeti gösterilen plan kapsamında ve hukuka uygun kişisel amaçlarla kullanın. Erişim veya cihaz sınırlarını aşmak; hak sahibinin yazılı izni olmadan içeriği çıkarmak, yeniden yayınlamak, dağıtmak, kaydetmek veya satmak; platform güvenliğini bozmak yasaktır.'],
        ['4. İçerik ve fikri mülkiyet', 'İçerik, marka ve yazılımların hakları sahiplerinde kalır. Abonelik, mülkiyet veya yeniden dağıtım hakkı vermez. Lisans sona erdiğinde veya hak talebi geldiğinde içerik kaldırılabilir.'],
        ['5. Planlar ve ödeme', 'Fiyat, para birimi, süre ve cihaz sınırları satın almadan önce gösterilir. Ödeme altyapısı etkinleştirilip koşullar açıkça sunulmadan ücretli plan kullanıma açılmış sayılmaz. Önizleme verileri ve test kodları gerçek satın alma değildir.'],
        ['6. İptal ve iadeler', 'İptal özelliği mevcut olduğunda aboneliği hesabınızdan iptal edebilirsiniz. İptal gelecekteki yenilemeyi durdurur; geçmiş ödemelerin otomatik iadesi anlamına gelmez. İade talepleri satın alma sırasında gösterilen satış koşullarına ve zorunlu hukuka göre değerlendirilir. Vazgeçilemeyen tüketici hakları saklıdır. Ödeme itirazı başlatmadan önce bizimle iletişime geçin.'],
        ['7. Kullanılabilirlik ve değişiklikler', 'Bakım, bağlantı, dağıtım hakkı değişiklikleri veya düzenleyici gereklilikler nedeniyle kanallar ve içerikler kullanılamayabilir. Süreklilik için çalışırız ancak kesintisiz oynatma garantisi vermeyiz.'],
        ['8. Sorumluluk', 'Hukukun izin verdiği ölçüde, hukuka aykırı kullanım, kontrolümüz dışındaki cihaz/bağlantı veya üçüncü taraf kesintilerinden doğan zararlardan sorumlu değiliz. Kanunen hariç tutulamayacak sorumluluklar saklıdır.'],
        ['9. İletişim ve güncellemeler', 'Hizmet veya hukuk değiştikçe koşullar güncellenebilir. Güncelleme sonrası kullanım, yalnızca hukukun izin verdiği ölçüde kabul sayılır. İletişim: anasgdxj@gmail.com.'],
      ],
    },
    contact: {
      eyebrow: 'Yardımcı olmak için buradayız',
      title: 'Destek ve İletişim',
      updated: 'Hesap e-postanızı ve sorunun açıklamasını ekleyin. Şifrenizi veya kart bilgilerinizi göndermeyin.',
      intro: 'Hesap, abonelik veya oynatma sorunları için e-posta yoluyla bize ulaşın.',
      sections: [
        ['Hesap desteği', 'Giriş, e-posta doğrulama, bağlı cihazlar veya kişisel veri talepleri.'],
        ['Abonelik ve ödeme', 'Plan, iptal veya iade talepleri. Mevcut önizlemede ödemeler etkin değildir.'],
        ['İçerik ve hak bildirimleri', 'İçerik veya kanal bağlantısını ve hak sahipliği ya da şikâyet ayrıntılarını gönderin.'],
      ],
    },
  },
};

export function LegalInfoPage({ page }: { page: LegalPageKind }) {
  const { lang } = useApp();
  const locale = (lang === 'en' || lang === 'tr' ? lang : 'ar') as keyof typeof copy;
  const content = copy[locale][page];
  const isRtl = locale === 'ar';

  return (
    <main dir={isRtl ? 'rtl' : 'ltr'} className="min-h-[70vh] bg-[#07080A] px-4 py-10 text-[#F4F5F7] sm:px-8 sm:py-16">
      <div className="mx-auto max-w-4xl">
        <a href="/" className="mb-10 inline-flex items-center gap-2 text-sm font-semibold text-[#E5B85E] transition hover:text-[#F4D38D]">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {copy[locale].back}
        </a>

        <div className="rounded-3xl border border-white/10 bg-[#101216] p-6 shadow-2xl sm:p-10">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E5B85E]/30 bg-[#E5B85E]/10 text-[#E5B85E]">
            {page === 'privacy' ? <ShieldCheck className="h-6 w-6" /> : page === 'terms' ? <FileText className="h-6 w-6" /> : <Headset className="h-6 w-6" />}
          </div>
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-[#E5B85E]">{content.eyebrow}</p>
          <h1 className="mb-3 text-3xl font-bold tracking-tight sm:text-4xl">{content.title}</h1>
          <p className="mb-6 text-xs text-[#9AA2B1]">{content.updated}</p>
          <p className="mb-9 max-w-3xl text-sm leading-8 text-[#C7CBD3]">{content.intro}</p>

          <div className="space-y-7">
            {content.sections.map(([heading, body]) => (
              <section key={heading} className="border-t border-white/[0.08] pt-6">
                <h2 className="mb-2 text-base font-bold text-white">{heading}</h2>
                <p className="text-sm leading-8 text-[#AEB5C2]">{body}</p>
              </section>
            ))}
          </div>

          <div className="mt-9 rounded-2xl border border-[#E5B85E]/20 bg-[#E5B85E]/[0.06] p-5">
            <p className="mb-3 text-sm font-semibold text-[#F4F5F7]">
              {page === 'privacy' && 'contact' in content ? content.contact : locale === 'ar' ? 'تواصل مع فريق StreamX:' : locale === 'tr' ? 'StreamX ekibiyle iletişim:' : 'Contact StreamX:'}
            </p>
            <a href="mailto:anasgdxj@gmail.com" className="inline-flex items-center gap-2 text-sm font-semibold text-[#E5B85E] hover:underline">
              <Mail className="h-4 w-4" aria-hidden="true" />
              anasgdxj@gmail.com
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
