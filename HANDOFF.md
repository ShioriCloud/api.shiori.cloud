# تحویل کار api.shiori.cloud

## ۲۰۲۶-۱۲-۱۸ — تشخیص خطای صندوق تأیید، مبنا 3671288

گزارش زنده نشان داد توکن و کلید بررسی بات با API تطابق دارند. یک ادمین مشترک پاسخ ۲۰۱ و صف خالی گرفت و یک ادمین غیرمشترک ۴۰۳ گرفت. بات هر پنج ثانیه هر دو را بررسی می‌کند. SSH ویندوز با اثر انگشت قبلی وصل شد، Node متوقف و وظیفه آماده با آخرین نتیجه صفر بود. کد، مجوزها و سرویس‌ها تغییر نکردند. قدم بعد محدود کردن درخواست‌های بررسی به ادمین مجاز بدون گسترش مجوزها و سپس آزمون کلید ورکر از حساب مالک در حالت تست است. سایر موارد قبلی باز هستند.

## ۲۰۲۶-۱۲-۱۸ — بررسی بات پس از ارتقا، مبنا 3671288

روی سرور بات cad6218 فعال شد، API 3671288 سالم و نام متغیرهای جدید در هر دو سرویس موجود بود. لاگ بات خطای تکراری دریافت یا تحویل پیش‌نمایش دارد. بررسی صندوق ادمین بدون ارسال در shiori-check-inbox.py روی لینوکس آماده شد و نیاز به اجرای روت دارد. SSH ویندوز timeout شد. پیش از تولید نتیجهٔ گزارش و اتصال ویندوز و کلید آن را بررسی کنید. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۱۸ — اصلاح ابزار استقرار، مبنا 3671288

پس از KeyError اسکریپت اول، با SSH بات 36af10b و سلامت API 3671288 تأیید شد. نسخهٔ دوم اسکریپت خارج مخزن انتقال یافت. شبیه‌سازی حذف فیلدهای اختیاری Docker و بازگشت از خطای صندوق ادمین موفق بود. فیلد دقیق خطای اولیه نامعلوم است. مرحله بعد اجرای نسخه دوم با روت و بررسی نتیجه پیش از اتصال ورکر است. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۱۸ — آماده‌سازی اتصال امن، مبنا 3671288

گزارش سرور اختلاف فهرست ادمین‌ها و تنظیمات واحد قدیمی با بات فعال را نشان داد. ایمیج cad6218 تأیید شده است. اسکریپت دیپلوی خارج مخزن منتقل و نحو و هش تأیید شد. اتصال مجدد به ویندوز پس از تغییر IP مبدأ timeout شد. بررسی کلید ویندوز در محیط شبیه‌سازی موفق بود. کلید و استقرار زنده هنوز تأیید نشده‌اند. ابتدا اجرای دیپلوی با روت و تأیید ادمین‌های مشترک و مقصدها، سپس تست احراز هویت ویندوز و بررسی لاگ‌های API و بات در حالت تست. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۱۸ — پیش از استقرار بات، مبنا 3671288

بررسی SSH هر دو سرور انجام شد. API روی 3671288 سالم است. بات 36af10b بدون Compose اجرا می‌شود و واحد ناموفق systemd به ایمیج دیگری اشاره دارد. وظیفهٔ ورکر fb89d2c آماده و Node متوقف بود. تست‌های ورودی، آرشیو و تصمیم بات گذشت. اسکریپت شناسایی خارج مخزن منتقل و هش و نحو بررسی شد. قدم بعد اجرای shiori-preflight.py با روت و بررسی گزارش برای ارتقای بات به cad6218 و اتصال دو کلید مستقل است. هنوز سرویس و مجوزها تغییر نکرده‌اند. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۱۸ — تست زنده موفق روی 3671288

نسخه و سلامت API از SSH تأیید شد. ثبت دستی Juukishi 25 در داشبورد انجام شد. پس از بازخوانی، رویدادها از ۴۱ به ۴۲ رسیدند، TEST_COMPLETED حفظ شد، فایل و کلید اصلی و نوع رایگان و تعداد ۲۵ قسمت تغییری نکرد. تاریخچهٔ اعلان‌ها یکسان ماند. کانال تلگرام مستقیماً بررسی نشد. این جاب را دوباره منتشر نکنید. کد تغییر نکرد. قدم بعد بررسی استقرار بات و دسترسی ویندوز برای آزمون تأیید تولید با قسمت جدید است. سایر موارد قبلی باز هستند.

## ۲۰۲۶-۱۲-۱۸ — اصلاح ثبت دستی از مبنای d191697

در ثبت دستی، لینک موجود free، hardsub یا softsub برای همان انیمه و قسمت حفظ می‌شود. در جاب تست بدون لینک واقعی همچنان ثبت ممنوع است. مسیر تأیید انتشار فقط سافت‌ساب را بررسی می‌کند. ابتدا سه تست با نسخه قبلی شکست خورد. پس از اصلاح، ساخت و هر ۵۳ تست شامل PostgreSQL موقت، Juukishi 25، ثبت هم‌زمان، حفظ رکوردها در هر دو حالت و نبود صف و اعلان تکراری موفق بود. فقط API نیاز به استقرار دارد و مهاجرت دیتابیس لازم نیست. پس از تطبیق نسخهٔ سرور، ثبت دستی همان جاب را از داشبورد انجام دهید و کلید، رویداد و اعلان‌ها را مقایسه کنید. تست زندهٔ اصلاح هنوز انجام نشده و موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۱۸ — تست زنده Juukishi 25 روی d191697

در پنل محلی متصل به سرویس اصلی یک بار ثبت دستی تأیید شد. درخواست با Register the real episode first رد شد. قسمت موجود free است و سرویس فقط softsub را جست‌وجو می‌کند. پس از بارگذاری مجدد TEST_COMPLETED، کلید فایل اصلی و تاریخچهٔ اعلان‌ها بدون تغییر بودند. مسیر ارسال اجرا نشد. مشاهدهٔ مستقیم کانال انجام نشد و لاگ بات تا زمان تست پوشش نداشت. کد تغییر نکرد. اقدام بعد بررسی پذیرش قسمت واقعی free در ثبت دستی با تست حفظ لینک و عدم ارسال و سپس تکرار آزمون پس از دیپلوی است. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۱۸ — بررسی زنده، مبنا d191697

دسترسی تشخیصی SSH فعال است. API روی d191697 سالم و داشبورد روی 352a47a با HTTP 200 است. کانتینر بات روی 36af10b بدون برچسب Compose در حال اجراست. واحد tel-bot.service با کد 125 شکست خورده و مالکیت کانتینر مشخص نیست. متغیرهای جدید بررسی انتشار در کانتینرها دیده نشدند. هیچ سرویس یا جابی تغییر نکرد. قدم بعد بررسی ثبت دستی Juukishi 25 در داشبورد و تعیین روش راه‌اندازی بات پیش از ارتقاست. وضعیت SSH ویندوز تأیید نشده است.

## ۲۰۲۶-۱۲-۱۸ — بررسی پیش از استقرار، مبنا d191697

بررسی ایمیج API و داشبورد موفق بود و اسکریپت پیش از بررسی ایمیج بات در تشخیص اطلاعات Compose متوقف شد. SSH برقرار است. کاربر استقرار به Docker و پوشهٔ بات دسترسی ندارد. کد تغییر نکرد و تست برنامه اجرا نشد. قدم بعد بررسی برچسب‌های کانتینر و مسیر فایل Compose با روت و دریافت خروجی Inspect ویندوز است. دیپلوی چهار جزء و ثبت دستی Juukishi 25 هنوز تأیید نشده‌اند.

## ۲۰۲۶-۱۲-۱۸ — آماده‌سازی نسخهٔ انتشار از db08ab5

ساخت و ۵۰ تست جلسهٔ قبل موفق بود. ابزار انتقال پوستر هم در بسته است و نباید مجدداً اجرا شود. بررسی تغییرات Git موفق بود. این نسخه به API، داشبورد، بات و ورکر هماهنگ نیاز دارد. استقرار و آزمون زنده تأیید نشده‌اند. ابتدا نسخهٔ کانتینرها و دسترسی ادمین را بررسی کنید و فقط ثبت دستی Juukishi 25 را از داشبورد تست کنید. انتشار و اعلان مجدد انجام نشود. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۱۷ — بررسی انتشار تولید، مبنا db08ab5

صف بررسی در progress.publication و تصمیم تراکنشی اضافه شد. تأیید، لینک آرشیو را ثبت می‌کند. اعلان فقط بعد از رسید انتشار درخواست می‌شود. بدون تغییر اسکیمای دیتابیس. ساخت و ۵۰ تست شامل PostgreSQL موقت موفق بود. ثبت دستی تکراری روی نمونهٔ محلی Juukishi 25 فقط یک رویداد ثبت کرد و لینک واقعی نمونه را تغییر نداد.

تغییرات محلی و دیپلوی‌نشده‌اند. API، بات، داشبورد و ورکر باید هماهنگ به‌روزرسانی شوند. گام بعدی بررسی تنظیمات دو کلید جداگانه، شناسهٔ کانال‌ها و ادمین و صف‌های قدیمی طبق PREMIUM-PUBLISH.md ورکر است. بعد از استقرار، برای Juukishi قسمت ۲۵ فقط ثبت دستی در داشبورد انجام شود. این قسمت قبلاً منتشر شده است. روی جاب واقعی اقدامی انجام نشده و پیام خصوصی، انتشار تولید و اعلان واقعی هنوز تست نشده‌اند. موارد باز قبلی برقرارند.

۲۰۲۶-۱۲-۱۷ · master · 31c7a9d

## وضعیت فعلی

تطبیق نام‌های جایگزین با سابقهٔ قسمت‌ها، تشخیص Part و استفادهٔ مجدد از جاب برای زیرنویس تکراری اضافه شده‌اند. ۳۳ تست اتوماسیون در سه مجموعه موفق بودند.

ورکر a577040 از GET موجود برای دریافت کپشن جاب تست تکمیل‌شده استفاده می‌کند.

تست واقعی Horemajo قسمت ۱۰ در ۲۰۲۶-۱۲-۱۷ با TEST_COMPLETED و پیشرفت ۱۰۰٪ به پایان رسید. پیش‌نمایش داشبورد شامل E01 تا E10 و لینک‌های مینی‌اپ برای قسمت ۱۰ بود. ظاهر پست و مقصد لینک‌ها با کلیک بررسی نشده‌اند.

در ۲۰۲۶-۱۲-۱۷ ورکر a577040 روی سرور ۳۲ تست را گذراند. ارسال دستی پیش‌نمایش قسمت ۱۰ و بازخوانی همان پست در تلگرام با ۱۶ ایموجی، ۲۲ لینک، دکمه و بدون نشان ویرایش تأیید شد. ارسال خودکار جاب جدید هنوز آزمایش نشده است.

در ۲۰۲۶-۱۲-۱۷ پس از ارسال ZIP تست قسمت ۱۰، تعداد جاب‌ها از ۶۲ به ۶۳ رسید. جاب آزمایشی دوم c0dae79f برای همان قسمت و ریلیز با تریگر زیرنویس به DOWNLOADING رسید. جاب قبلی f67d520e تکمیل شده بود. درخواست لغو پس از تکمیل جاب دوم رد شد. وضعیت TEST_COMPLETED تأیید شد. هیچ جابی حذف نشد.

محدودیت ۱۲۰ ثانیه‌ای تطبیق ASS و ZIP حذف شد و تحویل تکراری پیام واقعی دیگر جاب موفق را بازنشانی نمی‌کند. مشکل قبل از تغییر در PostgreSQL موقت بازتولید شد. ۳۳ تست اتوماسیون، ۸ تست PostgreSQL و بیلد موفق بودند. برای اجرای تست دیتابیس، SHIORI_PAIRING_TEST_URL را به PostgreSQL آزمایشی تنظیم کن.

## نقطهٔ ادامه

۲۰۲۶-۱۲-۱۷ · 31c7a9d · پنل محلی قالب قبلی Firefly Wedding و پیش‌نمایش E10 را از API دریافت کرد. ۱۶ ایموجی و ۲۲ لینک تأیید شد. ذخیره یا ارسال انجام نشد. گام بعد آزمون پوستر مستقل است.

۲۰۲۶-۱۲-۱۷ · 31c7a9d · health پاسخ موفق و مسیر قالب بدون ورود ۴۰۱ داد. نسخهٔ دقیق ایمیج تأیید نشد. تب داشبورد محلی بیلد شد. کد API تغییر نکرد. مرحلهٔ بعد تأیید revision و تست فرم با حساب مدیر و سپس اتصال ورکر است.

۲۰۲۶-۱۲-۱۷ · طبق خروجی سرور، بکاپ PostgreSQL و بررسی آرشیو و هش موفق بود. هر سه ستون اضافه شد و ۵۳ قالب کامل از ۳۲۲ انیمه و ۳۷۱ پیش‌نویس حفظ شدند. رسانه روی volume است. health موفق اما نسخهٔ در حال اجرا هنوز 1ee51e8 بود. ابتدا انتشار ایمیج 31c7a9d را در Actions بررسی کن و پس از دیپلوی revision و health را تأیید کن. کد تغییر نکرد.

۲۰۲۶-۱۲-۱۷ · انتشار روی master با [skip ci] برای جلوگیری از به‌روزرسانی زودهنگام Watchtower برنامه‌ریزی شد. پس از تأیید بکاپ و اجرای channel_publication.sql روی دیتابیس اصلی، گردش‌کار Publish Docker image روی master دستی اجرا شود و revision و health کنترل شود. اجرای سرور هنوز تأیید نشده است.

۲۰۲۶-۱۲-۱۷ · master بر مبنای 1ee51e8 · زیرساخت پوستر کتابخانهٔ رسانه و قالب انتشار ادمین، پیش‌نمایش بدون ارسال برای قسمت اول و progress.test_poster برای ورکر اضافه شد. اتصال قبلی تلگرام مستقل باقی می‌ماند. قرارداد در docs/CHANNEL_PUBLICATION.md است. بیلد، ۹۹ تست واحد و ۱۲ تست PostgreSQL موقت شامل مهاجرت تکرارپذیر و بازگشت به قالب قبلی موفق بودند. سرور و تلگرام تغییر نکردند. قبل از استقرار API اسکریپت scripts/sql/channel_publication.sql اجرا و ماندگاری رسانه و دسترسی به URL آن تأیید شود. گام بعد اتصال تب انتشار پنل، سپس پشتیبانی ورکر از پوستر دریافتی و تست واقعی قسمت اول است. این تغییر هنوز وضعیت تحویل تلگرام را ثبت نمی‌کند.

۲۰۲۶-۱۲-۱۷ · 1ee51e8 · ۴۳ تست کپشن و اتوماسیون موفق شد. API قالب تلگرامی و کپشن تست دارد. پوستر مستقل و وضعیت تحویل پیش‌نمایش به ورکر وصل نیست. بررسی بدون تغییر کد یا ارسال واقعی انجام شد. گام پیشنهادی بعدی توافق بر سر منبع پوستر در پنل و API، حفظ اتصال قالب ربات و گزارش تحویل ورکر به داشبورد است.

۲۰۲۶-۱۲-۱۷ · 1ee51e8 · کاربر پاک‌سازی صف و شروع دوبارهٔ ورکر تست را گزارش کرد. طبق SSH، ZIP قسمت ۱۰ Hotaru در ۰۷:۴۳:۴۰ UTC جاب d9563939 را ساخت و ASS در ۰۸:۰۷:۱۱ با dup=true همان جاب TEST_COMPLETED را برگرداند. جزئیات جاب تکمیل را نشان داد. فهرست همهٔ جاب‌ها به دلیل خطای اتصال محلی API بازخوانی نشد. health از سرور موفق بود. ابتدا بعد از رفع اتصال تعداد جاب‌های این قسمت را تطبیق بده. کد تغییر نکرد.

۲۰۲۶-۱۲-۱۷ · API 1ee51e8 و ورکر 4a3ebed · بازپخش دستی و بازخوانی پیش‌نمایش Hotaru E10 در کانال خصوصی روی همان پست ۱۰ موفق بود. کد تغییر نکرد. پس از تأیید پاک‌سازی صف و اجرای مجدد ورکر تست، برای ASS هم‌نام انتظار dup=true و همان جاب d9563939 در TEST_COMPLETED را بررسی کن. ارسال خودکار هنوز تأیید نشده است.

۲۰۲۶-۱۲-۱۷ · 1ee51e8 · خروجی verify ورکر 4a3ebed برای d9563939 خطای NO_MATCHING_TEST_COVER داشت. صف در شمارندهٔ ۵ متوقف است. ابتدا کاور و بازپخش خصوصی همان پیش‌نمایش را تأیید کن. نیازی به بازنشانی جاب API نیست. تغییری در کد یا تست اجرایی محلی انجام نشد.

۲۰۲۶-۱۲-۱۷ · 1ee51e8 · داشبورد جاب d9563939 را TEST_COMPLETED و ۱۰۰٪ نشان داد. لاگ ربات دریافت فایل را تأیید کرد. وضعیت ارسال پیش‌نمایش تلگرام مستقل از API است. کد تغییر نکرد. ابتدا صف ورکر 4a3ebed، کاور و نتیجهٔ --verify را بررسی کن. تست ASS پس از تعیین تکلیف پست خصوصی انجام شود.

۲۰۲۶-۱۲-۱۷ · جاب d9563939 به ARCHIVING با پیشرفت کلی ۸۲٪ رسید. ابتدا تکمیل ثبت آرشیو و ارسال خودکار پیش‌نمایش خصوصی را بررسی کن و سپس ASS هم‌نام را تست کن.

۲۰۲۶-۱۲-۱۷ · تست واقعی ZIP قسمت ۱۰ Hotaru no Yomeiri در ۰۷:۴۳:۴۰ UTC با dup=false جاب d9563939 را ساخت. رویداد داشبورد انتخاب خودکار ASW اولویت اول با ۱۰۲ سیدر، 1080p HEVC، دانلود، mux و اعتبارسنجی ۲۷۹٫۶ مگابایت را تأیید کرد. پروفایل این انیمه ASW را نمایش می‌داد و این تست به‌تنهایی مسیر پروفایل خالی را اثبات نمی‌کند. کد تغییر نکرد.

۲۰۲۶-۱۲-۱۷ · کاربر اجرای نسخهٔ جدید ورکر را در Test Mode گزارش کرد. بررسی فقط‌خواندنی داشبورد نشان داد از ۶۴ جاب تنها قسمت‌های ۳ تا ۵ Firefly Wedding سابقه دارند. پروفایل فعال با عنوان Hotaru no Yomeiri و اولویت ASW سپس Judas است. قسمت ۱۰ ریلیز ASW دارد و زیرنویس آن در آرشیو ثبت شده ولی جاب قابل مشاهده ندارد. پس از ارسال ZIP تست، ابتدا dup=false و شناسهٔ جدید را از ربات و سپس گروه انتخابی و پیش‌نمایش را بررسی کن. تست واقعی جدید هنوز اجرا نشده است.

۲۰۲۶-۱۲-۱۷ · ورکر 4a3ebed روی main گیت‌هاب تأیید شد. ۳۶ تست آفلاین محلی موفق بود. کد API در 1ee51e8 تغییری نکرد. استقرار ویندوز تأیید نشده است. ابتدا نسخه و حالت تست سرور را بررسی کن و سپس جاب جدید ZIP، پیش‌نمایش خودکار و ارسال ASS هم‌نام را دنبال کن.

۲۰۲۶-۱۲-۱۷ · در ورکر محلی بر مبنای a577040 رفتار پروفایل خالی بازتولید و پیش‌فرض ASW سپس Judas در جست‌وجو و انتخاب اعمال شد. ۳۶ تست آفلاین ورکر موفق شدند. API در 1ee51e8 تغییری نکرد. پس از استقرار ورکر، انتخاب ریلیز را در رویدادهای جاب تازهٔ تست بررسی کن.

۲۰۲۶-۱۲-۱۷ · The Detective Is Already Dead S2 فعال است. داشبورد ASW سپس Judas نمایش داد، اما رویداد جاب تست E11 به شناسهٔ 2e225ff5 انتخاب خودکار Erai-raws با 1080p و HEVC و ۱۳۱ سیدر را بدون امتیاز گروه ثبت کرده است. داشبورد برای فهرست خالی هم پیش‌فرض نشان می‌دهد. پروفایل هنگام claim معلوم نیست. گام بعد بازتولید با پروفایل خالی و null و بررسی اولویت پیش‌فرض ورکر است. تنظیمات دستی تغییر نکرد. تست اجرایی انجام نشد.

۲۰۲۶-۱۲-۱۷ · بررسی کد در 1ee51e8 و داشبورد و ورکر نشان داد پیش‌فرض ASW سپس Judas است. پیشنهاد بر اساس آخرین ریلیز ممکن است گروه دیگری را اول بگذارد. اولویت تیم ASW در صورت امکان است. نام انیمه و پروفایل مورد مشاهده برای Erai-raws هنوز مشخص نیست. ابتدا گروه‌های ذخیره‌شده را با آخرین ریلیز آن مقایسه کن. کد یا تنظیمات تغییر نکرد و تست اجرایی انجام نشد.

۲۰۲۶-۱۲-۱۷ · بررسی داشبورد بدون تغییر کد یا تنظیمات. میان ۶۴ جاب، برای Horemajo فعال فقط قسمت‌های ۱۰ و ۱۱ ثبت شده بودند. پیشنهاد تست قسمت ۱۲ است. در ۵۰ فایل قابل مشاهدهٔ بررسی زیرنویس و لاگ اخیر ربات برای ۱۲ موردی دیده نشد. کل سابقهٔ دریافت و موجود بودن ریلیز تأیید نشده. پس از ارسال ZIP با #test ابتدا dup و شناسهٔ جاب را بررسی کن.

۲۰۲۶-۱۲-۱۷ ساعت ۰۷:۰۸:۰۱ UTC · لاگ SSH ربات برای ZIP قسمت ۱۱ Horemajo مقدار dup=true داشت. داشبورد همان جاب b54f3dfd را در حالت TEST_COMPLETED با پیشرفت ۱۰۰٪ و ریلیز ASW 1080p نشان داد. این ارسال جاب جدید نساخت. برای آزمون ZIP سپس ASS و پیش‌نمایش خودکار، ابتدا نبود جاب و زیرنویس قبلی قسمت منتخب را بررسی کن. کد تغییر نکرد.

۲۰۲۶-۱۲-۱۷ · تایمر مستقل لاگ‌ها روی سرور فعال و enabled است. در دو بررسی SSH به فاصلهٔ ۶۷ ثانیه، زمان تغییر هر چهار فایل فقط‌خواندنی یک دقیقه جلو رفت و استخراج موفق بود. فایل API در هر دو بررسی خالی بود و علت تأیید نشده است. health موفق بود و ۳۳ تست محلی اتوماسیون مجدداً گذشتند. کد API تغییر نکرد. گام بعدی ارسال ZIP قسمت تازه با #test و بررسی پیش‌نمایش خودکار ورکر در کانال تست است. پس از TEST_COMPLETED، فایل ASS هم‌نام را با #test ارسال و شناسهٔ جاب را در لاگ ربات مقایسه کن.

سرور اجرای 1ee51e8 و پاسخ موفق health را تأیید کرد. در ۲۰۲۶-۱۲-۱۷ از طریق SSH دسترسی فقط‌خواندنی به پوشه و چهار فایل لاگ استخراج‌شده تأیید شد. این فایل‌ها لحظه‌ای نیستند. لاگ ربات در ۰۶:۵۳:۵۱ UTC برای ZIP قسمت ۱۰ مقدار dup=true و همان جاب اصلی f67d520e در وضعیت TEST_COMPLETED را نشان داد. در تست بعدی ترتیب ZIP و سپس ASS را برای قسمتی تازه بررسی کن.

 مسیر premium-publish برای تولید در کنترلر بات وجود ندارد. انتشار عمومی و اعلان تغییری نکرده‌اند.

۲۰۲۶-۱۲-۱۷ · master · 31c7a9d — ابزار انتقال پوستر تلگرام به media_assets و تست‌ها اضافه شدند. دو تست روی PostgreSQL موقت و تلگرام شبیه‌سازی‌شده موفق بودند، شامل حفظ قالب و کپشن، جلوگیری از بازنویسی و پاک‌سازی فایل هنگام rollback. نسخهٔ e021f4da (ابتدای SHA256) به سرور منتقل و هش تطبیق داده شد. اجرای واقعی به روت نیاز دارد و هنوز انجام نشده است. ابتدا --hotaru و سپس بررسی پوستر در داشبورد و پیش‌نمایش قسمت ۱۰ با ۱۶ ایموجی و ۲۲ لینک. فقط پس از تأیید، اجرای گروهی طبق docs/CHANNEL_PUBLICATION.md انجام شود. دریافت پوستر از رسانه توسط ورکر هنوز تأیید نشده است.
۲۰۲۶-۱۲-۱۷ · 31c7a9d — پس از اجرای پایلوت توسط کاربر، در داشبورد محلی متصل به API اصلی تصویر ۱۲۸۰×۷۲۰ Firefly Wedding و انتخاب کپشن قبلی تلگرام تأیید شد. HTML پیش‌نمایش قسمت ۱۰ از اولین ایموجی تا پایان با قبل یکسان بود (۱۶ ایموجی و ۲۲ لینک نمونه). ارسال تلگرام انجام نشد. مرحلهٔ بعد اجرای --remaining توسط روت با شناسهٔ رسانهٔ تأییدشدهٔ Hotaru و کنترل --plan است. انتقال گروهی هنوز تأیید نشده است.
۲۰۲۶-۱۲-۱۷ · 31c7a9d — اتصال SSH و خوانایی چهار لاگ، health و تصویر Hotaru از API اصلی (HTTP 200، JPEG، 148848 بایت) تأیید شد. sudo و Docker در دسترس نیستند. گام بعدی فعال‌سازی گزارش محدود --plan با روت و بررسی تعداد باقی‌مانده است. انتقال گروهی نامشخص است.
۲۰۲۶-۱۲-۱۷ · 31c7a9d — SSH و sudo بدون رمز فقط برای shiori-poster-status بدون آرگومان تأیید شد. گزارش واقعی ۵۳ قالب، ۵۲ مورد در انتظار و تنها پوستر ثبت‌شده Hotaru با شناسهٔ تأییدشدهٔ داشبورد را نشان داد. داده‌ها تغییر نکردند. گام بعد اجرای --remaining با روت و بررسی مجدد گزارش و داشبورد است.
۲۰۲۶-۱۲-۱۷ · 31c7a9d — دو اجرای مجاز گروهی در اولین عنوان my-happy-marriage-special-episodes با INVALID_PHOTO قبل از نوشتن متوقف شدند. ۵۲ مورد باقی است. داشبورد کپشن SayaKa، E01–E03 و #WataKon و پوستر تلگرامی را نشان داد. نسخه ba013269 با بررسی مسیر و محتوای JPEG/PNG و رد خطاهای موردی آماده شد. دو تست محلی با PostgreSQL و تلگرام شبیه‌سازی‌شده گذشتند. فایل روی سرور تطبیق هش شد. بعد از نصب توسط روت، اجرای shiori-poster-import، بررسی Skipped و shiori-poster-status و تطبیق نمونه‌ها در داشبورد لازم است.
۲۰۲۶-۱۲-۱۷ · master 31c7a9d — نسخه ba013269 روی سرور ۵۲ پوستر را منتقل کرد، صفر ردشده، صفر باقی‌مانده از ۵۳. مقایسه فیلدهای قالب و کپشن هر ۵۲ مورد موفق شد و SHA256 پاسخ رسانه API برای هر ۵۲ فایل یکسان بود. داشبورد محلی برای My Happy Marriage Special Episodes، Grand Blue S3 و The Detective S2 پوستر ۱۲۸۰×۷۲۰ و کپشن قبلی نشان داد. متن My Happy Marriage با قبل یکسان بود. پیش‌نمایش قسمت سوم آن و قسمت دوم Grand Blue موفق بود. پیام تلگرام ارسال نشد. قدم بعدی بررسی اتصال ورکر به رسانه شیوری و تست ارسال خصوصی بدون پست قبلی است. دسترسی محدود انتقال همچنان برقرار است.
۲۰۲۶-۱۲-۱۷ · master 31c7a9d — اتصال محلی ورکر بر پایه 4a3ebed به test_poster و test_preview انجام شد. تغییر API لازم نشد. ۴۴ تست اتوماسیون و قالب انتشار API و ۳۹ تست ورکر موفق شدند. قدم بعد از استقرار ورکر تست واقعی با جاب تازه در کانال خصوصی است. جاب‌های قدیمی فاقد پوستر به‌صورت خودکار به‌روز نمی‌شوند.
۲۰۲۶-۱۲-۱۷ · 31c7a9d — پس از گزارش اجرای ورکر 8768f60، جاب تست Juukishi E25 در داشبورد در SEARCHING، تلاش دوم از پنج و بدون ASW یا Judas بود. پوستر بارگذاری و پیش‌نمایش نمونه E25 تولید شد. وضعیت کانال خصوصی و ادامه پردازش تأیید نشده است. ابتدا جاب 254a7966 را دوباره بررسی کن. انتشار عمومی انجام نشد.
۲۰۲۶-۱۲-۱۷ · 31c7a9d — بررسی امکان انتظار ریلیز با ورکر 8768f60. پیش‌فرض پس از ۵ جست‌وجوی ناموفق با فاصله ۹۰ ثانیه NEEDS_REVIEW است. پیشنهاد برای ادامه فیلتر سررسید در claim و زمان‌بندی پایدار جست‌وجو بدون مسدودکردن صف است. فقط بررسی کد انجام شد، تست تازه اجرا نشد.

۲۰۲۶-۱۲-۱۷ · انتظار ریلیز روی API مبنای 31c7a9d، ورکر 8768f60 و داشبورد e6df7b3 پیاده شد. WAITING_FOR_RELEASE، جست‌وجو در فاصله‌های ۲، ۵، ۱۵، ۳۰ و ۶۰ دقیقه، هشدار داشبورد پس از ۲۴ ساعت، مهلت ASW از اولین مشاهدهٔ Judas معتبر، انتخاب دستی و جست‌وجوی فوری. ۳۷ تست API و ۴۲ ورکر، بیلد API و داشبورد، برچسب زمان و هشدار پنل و آزمایش PostgreSQL موقت با کپی مشخصات جاب Juukishi E25 و ۱۵ جاب در انتظار موفق بودند. خطای نام مستعار کوئری PostgreSQL اصلاح و دوباره تست شد. تست زنده هنوز انجام نشده است. ابتدا استقرار API، سپس داشبورد و ورکر ویندوز در Test Mode و بررسی جاب 254a7966 بدون ارسال دوبارهٔ زیرنویس. اگر به NEEDS_REVIEW علت نبود ریلیز رفته همان جاب را پس از ارتقا دوباره جست‌وجو کن. موارد باز قبلی برقرارند.
۲۰۲۶-۱۲-۱۷ · بررسی پیش از انتشار قابلیت انتظار ریلیز با ۳۷ تست API، ۴۲ تست ورکر و بیلد API و داشبورد موفق بود. ابتدا نسخهٔ API و داشبورد را از روی revision ایمیج تأیید کن، سپس نسخهٔ ویندوز را در Test Mode اجرا کن. وضعیت زنده و ارسال تلگرام هنوز به بررسی نیاز دارند.
۲۰۲۶-۱۲-۱۷ · پوش و تطبیق GitHub برای API db08ab5، داشبورد db8c1b3 و ورکر d7b5812 انجام شد. تست‌ها و بیلدهای فوق موفق بودند. لوگو تغییر نکرد. اسکریپت دیپلوی در مسیر /home/shiori-deploy/shiori-release-db08ab5.sh قرار گرفت و bash -n و هش تأیید شد. پیش از آپدیت دستی، جاب تست Juukishi E25 ریلیز ASW را انتخاب کرده و دانلود در ۷٪ دیده شد. توقف یا Retry نکن. ابتدا تکمیل جاب و PASS تلگرام را بررسی کن، سپس نسخه‌های سرورها و انتظار روی جاب فاقد ریلیز را تأیید کن. استقرار واقعی هنوز تأیید نشده است.
۲۰۲۶-۱۲-۱۷ · db08ab5 — داشبورد Juukishi E25 را ۱۰۰٪ TEST_COMPLETED نشان داد. SSH ثبت MKV و فعالیت کانال تست حدود ۱۰ ثانیه بعد را نشان داد. کپشن ۱۹ ایموجی و ۲۷ لینک داشت. تحویل پوستر و دکمه نیازمند تأیید done و intent در ورکر ویندوز است. ارسال مجدد انجام نشد.
۲۰۲۶-۱۲-۱۷ · db08ab5 — کاربر دریافت پیش‌نمایش Juukishi با پوستر، ایموجی و دکمه و انتشار دستی پست اصلی را تأیید کرد. در پنل ۲۵ قسمت و فایل اصلی Juukishi E25 با نام عادی ثبت است. لینک و اعلان بررسی نشده‌اند. پست تکراری نساز. گام بعدی بررسی مسیر استفاده از فایل موجود در آرشیو با تأیید مدیر برای موارد آینده است. هیچ جاب یا پستی تغییر نکرد.

## 2026-12-18 | 3671288
API requires SHIORI_REVIEWER_IDS for bot review, dashboard decisions and legacy publish. Build and 54 tests passed. Deploy API and bot together with the same single owner ID. Verify inbox success and other admin denial before linking the worker secret. Stay in test mode until ready for a fresh Production episode. Add second reviewer only after successful Production test. Never replay manually published Juukishi 25.

2026-12-18 | SSH confirmed healthy API e55a14a and running bot cad6218. Release of bot 34e9b8b stopped before switching because the candidate used the old environment. Uploaded owner installer v2 with staged reviewer configuration. Syntax, local sample environment and remote checksum passed. Next run as root, verify owner inbox and second admin denial before worker linking. Production pending.

2026-12-18 | SSH verified API e55a14a healthy, bot 34e9b8b running in test mode, owner inbox allowed, other admin denied. No recurring 403 in refreshed bot log. Windows SSH OK, previous status fb89d2c. Next verify worker key under Windows runtime account before controlled Production test. Second reviewer deferred until success.

2026-12-18 | API e55a14a, bot 34e9b8b, worker fb89d2c. Operator confirmed worker key probe and persistence. SSH confirmed health and access report, no independent receipt trace. Trial scripts syntax checked only. Next verify empty live queue, channels and Windows account, briefly switch intake, restore test intake before running live worker. Live queue is shared. No Production change performed.

2026-12-18 | Worker fb89d2c reauthenticated to API e55a14a without claiming work. Trial preflight failed a combined check. Local v2 launcher reports individual mismatches and treats legacy uploadOut createDraft separately from jobRunner. Syntax and mock checks passed. Next rerun Check and verify live queue before starting. Production remains unverified.

2026-12-18 | Operator confirmed Windows fb89d2c v2 Check passed with legacy createDraft false. SSH verified API e55a14a health, bot 34e9b8b running and trial script checksum. No queue access via SSH. Next root start checks queue before LIVE, then restore test intake after one new submission and verify only that job before worker Run. No live change yet.

2026-12-18 | Dashboard 352a47a, API e55a14a. Read-only UX audit started. Checked routes, broadcast defaults, bulk retry and review controls. Browser redirected to login. Next inspect authenticated pages and report priorities. No source, logo or live data changes. Production restore still unconfirmed.

2026-12-18 | Audit completed on dashboard 352a47a, API e55a14a. Reviewed authenticated routes, reports tab, selected 390px views and source. No mutations or build. 35 review cards outside repo. First discuss broadcast defaults, bulk retry scope across modes and effective reviewer permissions. Inbox 50 visible of 162, empty message transient. Second role, real sends and errors untested. Production intake restore unconfirmed. Existing local changes preserved.

## 2026-12-18 | API e55a14a · dashboard 352a47a
Local P0 changes. Broadcast requires explicit audience and Telegram choice, preview token bound to actor, content and recipients (single process, five minutes), optional self-only Telegram test. Selected retries use jobs/retry-selected, explicit mode, row locks and revision checks. Job detail supplies effective reviewer capability. Shared RTL confirmation dialog introduced. Deploy API first, then dashboard. No schema changes. Both builds passed, 61 focused Jest tests passed with temporary PostgreSQL, three isolated dashboard flows passed in temporary jsdom harness with mocked API (broadcast, selected retry, reviewer roles). Existing logo hash unchanged. No real messages, deployment or second administrator changes. Next inspect live role behavior after deployment, confirm intake restored to test, continue shared design standards. Keep Production episode test and second reviewer pending.
2026-12-18 | P0 pushed to master. GitHub builds passed. SSH verified automatic deployment of API 59f6ad3 and dashboard 04969b5, health OK and dashboard HTTP 200. Cached browser initially showed prior UI. Reload verified no default audience or Telegram delivery and disabled preview. No sends. Logo untouched. Next standardize shared design. Production episode and second role tests still pending.

## 2026-12-18 — Dashboard design review (59f6ad3)
Dashboard 04969b5 uses existing API contracts. No API app changes or new API tests in this design phase. Dashboard build and mocked P0 checks passed. Worker heartbeat and bot mode are not inferred. Next review the local UI with authenticated data. Prior production trial and second reviewer follow-up remain open.
2026-12-18 (dashboard 04969b5, API 59f6ad3) Local Origin returned 500, direct health OK. Temporary loopback Vite proxy on localhost:4173 passed health. No production changes. Next authenticate locally and verify all six task links. Prior open items unchanged.
2026-12-18 (dashboard 04969b5, API 59f6ad3) Authenticated localhost review passed all six task links, schedule expansion and 7/14-day chart. Filtered empty jobs show misleading generic queue copy. Next improve empty copy and recheck when matching jobs exist. No production writes. Earlier items remain open.
2026-12-18 (dashboard 04969b5, API 59f6ad3) Local automation redesign, filtered empty states, stats links, grouped searchable inbox and pagination using existing offset. Build passed. Authenticated checks passed for failed/approval, active anime, page 2, missing numbers and search. Of 162 entries, 2 test, 156 numbered files map to 63 title/episode names with catalog links (not verified versions), 4 ZIPs without numbers across 3 names. Next inspect these archives before cleanup. No API app changes or production writes. Earlier items remain open.
2026-12-18 (API 59f6ad3, dashboard 04969b5) Added admin archive preview, transactional selected archive/restore with prior status and audit metadata, no migration. Dashboard adds archive controls and inline studio/genre creation in new anime info and existing relations. Dashboard build, mocked draft selection and archive/restore passed. API build typecheck and 41 automation tests passed (8 skipped). Full typecheck has unrelated test/app.e2e-spec.ts supertest error. No live writes. Local session unavailable for final UI verification. Next deploy API before dashboard, verify preview against 156 candidates and one round trip before bulk use. Earlier items remain open.
2026-12-18 | API 44576d0 and dashboard d03ffc0 pushed master. Actions succeeded, SSH verified both live revisions and health checks passed. Production single Toaru E05 ASS archive 162 to 161 and restore to 162, original settings bucket restored and archive empty. No bulk mutation. Preview eligible 131/156. Next review 4 Tantei and 2 Tokyo punctuation mismatches plus 8 Chitose and 11 Kusuriya likely cross-part IDs before bulk. Preserve prior outstanding tasks. Dashboard logo unchanged.
2026-12-18 | Baseline 44576d0, dashboard d03ffc0. Archive matcher normalizes word-boundary punctuation and checks explicit series membership and absolute source on cross-part matches. No intake changes. Build typecheck passed and automation tests 43 passed, 8 skipped. Next verify preview exactly before applying group.

## برنامهٔ بعدی شیوری | ۲۰۲۶-۱۲-۱۸
- بعد از بررسی بایگانی، پیش از ادامهٔ طراحی داشبورد، از مالک دربارهٔ مسیرهای دسترسی، کاربران هدف، محدودیت‌ها و داده‌های موردنیاز از AniList و MyAnimeList سؤال کن. در طراحی اجازهٔ تغییر ظاهر و چیدمان برای بهبود تجربه وجود دارد. تغییر لوگو جداگانه است.
- بررسی زیرساخت شبکه با ترسیم مسیرهای واقعی DNS، TLS، پراکسی، کش، API، داشبورد، فایل و ربات. مقایسهٔ حفظ آروان، استفادهٔ گزینشی و مسیر مستقیم بر اساس دسترس‌پذیری، امنیت مبدأ، هزینه، کارایی و امکان بازگشت. پیش از تصمیم، تنظیمات را تغییر نده.
- پژوهش مستقل مینی‌اپ تلگرام پیش از کار روی آن. مسیرهای بارگذاری داخل تلگرام، دسترسی به API و رسانه، وابستگی‌های خارجی، سیاست دریافت و نگهداری داده و آزمون روی شبکه‌های هدف را جداگانه بررسی کن. ابتدا نکات کاربر را بگیر.
2026-12-18 | dc869a8 deployed and healthy. Preview 150/156, zero writes. Corrected TYBW P4 alias after normalization and tested P3 exclusion. 43 passed, 8 skipped, build typecheck OK. Verify full preview before applying.
2026-12-18 | API 18efea1 and dashboard d03ffc0 verified via SSH, API healthy. Archive tests 43 passed 8 skipped. Compared all 162 names including duplicates, archived 156 production files for 63 episodes, reread archive and verified all pairs. Inbox now 4 unnumbered ZIP and 2 tests, no more matches. Contents not compared. No additional actions on these six. Next ask owner for network and AniList/MAL requirements per plan. Prior unrelated open items retained.

## ۲۰۲۶-۱۲-۱۸ | ادامه از سیستم شرکت
نسخه‌های کد API 18efea1، داشبورد d03ffc0، مینی‌اپ 204c2a9، بات 34e9b8b و ورکر fb89d2c. این کامیت فقط مستندات است. آخرین موارد باز قبلی برقرارند. تا بررسی مشترک، تنظیمات سرور و DNS را تغییر نده. اول HANDOFF مخزن API را برای نتیجهٔ بررسی شبکه بخوان.
SSH خواندنی، API سالم. وضعیت UFW در فایل غیرفعال است، قوانین مؤثر میزبان و فایروال ارائه‌دهنده نامعلوم‌اند. انتشار پورت‌های API و مانیتورینگ روی همهٔ آدرس‌ها، اتصال سوکت Docker به مانیتورینگ، خوانایی محلی فایل‌های محیط و سیاست مؤثر SSH نیازمند بازبینی با مالک است. اقدام بعدی تکمیل گزارش و طرح آزمون آروان در برابر مبدأ، بدون تغییر عملیاتی.
درخواست بعدی محصول، ورود موردی اطلاعات انیمه از AniList با ID و idMal و همگام‌سازی تاریخ و ساعت قسمت‌های عقب‌افتاده است. تقویم عمومی با AniList و کش ۳۰ دقیقه‌ای و scope=shiori با برنامهٔ محلی تفاوت دارند. تطبیق فصل و شماره محلی، اولویت اصلاح دستی، محدودیت نرخ و شرایط استفاده را رعایت کن.

## ۲۰۲۶-۱۲-۱۸ | نتیجهٔ بازبینی فقط‌خواندنی شبکه و طرح مقایسه
مبنای سرویس 18efea1، داشبورد d03ffc0. در این مرحله کد و پیکربندی تغییر نکرد. تست‌ها شامل SSH، سوکت‌های محلی، وضعیت سرویس‌ها، مجوز فایل‌ها، Compose و هدرهای عمومی بود. Windows SSH timeout. یافته‌های اولیهٔ بالاتر برقرارند.
- حساب محدود عملاً امکان خواندن شش فایل محیط را دارد. مقادیر خصوصی ثبت نشدند. قبل از اصلاح، حساب سرویس و دسترسی پشتیبان‌گیری و استقرار را تعیین کن. محدودیت دسترسی و ارزیابی نیاز به چرخش کلیدها در اولویت است.
- Docker socket در Compose پایش و به‌روزرسانی تعریف شده. پایش عمومی را از کنترل Docker جدا کن. دسترسی مستقیم از اینترنت به پورت‌های سرویس‌ها تأیید نشده. با مالک، فایروال ارائه‌دهنده، قواعد مؤثر Docker و میزبان، تنظیمات مؤثر SSH با Match و دسترسی جایگزین را پیش از هر تغییر بررسی کن. هدرهای امنیتی پاسخ نمونه API و داشبورد کامل نیستند. قواعد پنل آروان و حفاظت مبدأ بررسی نشده‌اند.
- تصمیم درباره CDN هنوز باز است. طرح زیر اجرا نشده. حفظ DNS و TLS و تمام کنترل‌های دسترسی الزامی است. برای پایلوت از یک کلاینت مجاز در هر شبکه، A با DNS عادی، B فقط برای همان درخواست با curl --resolve و نام دامنه و SNI یکسان، بدون غیرفعال‌کردن بررسی گواهی. اگر دسترسی مبدأ محدود بود، مسیر را باز نکن و نتیجه را مسدود ثبت کن. مقصد مستقیم را در کد یا لینک عمومی منتشر نکن. فقط GET عمومی بدون کوکی، توکن و اطلاعات تلگرام.
- HTML مینی‌اپ، JS هش‌دار هم‌نسخه، یک پوستر و تقویم عمومی scope=shiori. وضعیت، نوع و صحت محتوا، نسخه، DNS، اتصال، TLS، TTFB، زمان کامل، اندازه، کش و خطا را ثبت کن. DNS در B حذف می‌شود، زمان بدون DNS را جدا مقایسه کن. درخواست‌های مستقل و بازاستفاده از اتصال و HIT/MISS/BYPASS جدا گزارش شوند.
- همراه اول، ایرانسل، اینترنت ثابت، با و بدون VPN و خروجی‌های ثابت مشخص. ۱۰ جفت تصادفی AB/BA در سه بازه به مدت سه روز برای هر حالت، فاصله و سقف درخواست، توقف در 429 یا اختلال. نرخ موفقیت و p50 و p95 و اختلاف زوجی را جدا گزارش کن. بدون ثبت IP شخصی. داخل Telegram Android و iOS و Desktop مسیر موجود با MTProxy و VPN کامل و تفکیکی جدا، اجرای سرد و گرم، زمان پوستر و تعامل و رسیدن به قسمت درست از لینک کانال. curl مدل WebView نیست. آزمون مستقیم داخل WebView به مسیر تست کنترل‌شده و تأیید بعدی نیاز دارد.
- اولویت دسترسی و صحت و سپس p95 و هزینه است. در صورت ابهام مسیر فعلی را نگه دار. پیش از هر اقدام عملیاتی گزارش و طرح را با مالک مرور کن. موارد باز قبلی برقرارند.
