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
2026-12-18 | Baseline 624b035. Reviewed owner-provided root audit only. Successful SSH logins and root key ownership require attribution before changes. Password auth effective, UFW inactive, Docker exposure and environment-file access confirmed at host level. Health samples passed. No remote changes or code tests. Next confirm out-of-band recovery, inspect authentication history and verify an independent key-only administrative login. Earlier open items remain.
2026-12-18 | Baseline 624b035. Owner reports ParsPack, variable VPN and root password use. Matched deploy fingerprint locally. Unattributed root key activity requires checking office keys and provider logs before any hardening or new trust. No SSH, DNS or service changes. Preserve logs and confirm independent recovery. Earlier open items remain.
2026-12-18 | Baseline 624b035. Owner recalls office root access. All observed key logins for root on one workday. Read-only public fingerprint comparison tested at home, no match. Await office check. No changes to credentials or server. Prior items remain.
2026-12-18 | Baseline 624b035. Read-only SSH metadata check. Backup scripts reference environment files. Local backup log last modified Sep 23 and latest visible local backup files Jun 22. Remote retention and root cron unknown. Next verify actual scheduling and last successful off-host backup before permission changes. Office fingerprint check deferred until morning. No service changes.
2026-12-18 | Baseline 624b035. Read-only SSH and configured remote backup check. One current object per database and MinIO prefix dated 2026-09-23 UTC. Both gzip streams passed. SQL has completion marker and 79 table definitions, no restore tested. MinIO tar only internal metadata. API uploads volume missing from those scripts. No standard rclone binary found. Next root check cron, actual mounts and any separate backups, then prioritize verified fresh snapshots including media. No server changes. Other pending issues preserved.
2026-12-18 | Baseline 624b035. Root audit shows no scheduled backup or rclone. Previous manual DB dump on Dec 17. Prepared one-off root backup script outside repo, staged only, syntax and synthetic GPG round trip passed. Production dump, isolated restore, media check, ancillary backup and off-host copy NOT verified. Next review operator execution output and verify independent encrypted copies before changing automation. No production config changes.
2026-12-18 | Baseline 624b035. Staged manual backup v2, separate hidden terminal input checks for empty, short and unequal passphrases. SSH checksum and Bash syntax verified. Root run and actual backups pending. Previous tasks preserved.
2026-12-20 | Baseline 624b035. SSH deploy access restored via local agent. No read permission for root snapshot directory, no Docker rights. Existing bucket still only two Sep 23 objects. Staged inactive drafts in deploy home shiori-recovery-20261220. SHA256 matched local copies, syntax and synthetic encrypted manifest testing with mock object storage passed including corrupt checksum rejection. No production restore or upload confirmed. Daily timer NOT installed. Next verify actual v2 output in trusted privileged context, then independent offsite readback and plan retention, credential provisioning and alerting before enabling. API health OK. Prior items unchanged.

## 2026-12-20 | 624b035 | بکاپ سرور
نصاب نسخه ۳ خارج مخزن روی سرور آماده و هش دو نسخه تطبیق داده شد. بررسی نحوی Bash، کامپایل Python، واردکردن boto3 و بررسی واحدهای systemd موفق بود. هشدارهای جانبی مربوط به دسترسی واحد بات و XFS بودند. کد API تغییر نکرد. نصب روت، بررسی نسخه دوم، تست بازیابی مستقل PostgreSQL و رسانه‌ها، انتقال آروان و زمان‌بندی هنوز تأیید نشده‌اند. پس از نصب ابتدا وضعیت و check را بررسی کنید. فقط نسخه کامل پس از موفقیت بررسی منتقل شود. سپس fresh و تطبیق محتوای آروان، بعد enable برای اجرای روزانه حدود 04:00 UTC. سیاست نگهداری و هشدار خطا همچنان باز است. موارد باز قبلی برقرارند.

### 2026-12-20 | 624b035 | نتیجه عملیاتی
با SSH بررسی نسخه دوم NO ORIGINAL SNAPSHOT داد. نصب‌کننده فقط یک تطابق یکتا در ۱۸ دسامبر UTC را قبول می‌کند. وضعیت نسخه قدیمی نامعلوم و انتقال آن انجام نشده. بکاپ تازه ۲۰ دسامبر در PostgreSQL ایزوله بازیابی شد (۳۲۵ انیمه، ۳۹۲۹ قسمت، ۵۶۶ رسانه، صفر مغایرت، ۵۶۸ فایل). دریافت مجدد از آروان و کنترل هش موفق، سرویس با کد صفر تمام شد. تایمر فعال و اولین اجرا برای ۲۱ دسامبر 04:02:43 UTC برنامه‌ریزی شد. اقدام بعدی بررسی فهرست آرشیوهای قبلی با روت و کنترل اولین اجرای روزانه، سپس سیاست نگهداری و هشدار. تغییر کد نداشتیم.

### 2026-12-20 | 624b035 | نگهداری و اعلان
نصاب shiori-policy-v1.sh خارج مخزن روی سرور آماده شد. نصب با روت و تحویل پیام آزمایشی هنوز تأیید نشده. آزمون Bash، بررسی واحدها، شبیه‌سازی ۲۴۰ روز (۲۵ نسخه) و توقف با مانیفست ناسازگار موفق بود. نگهداری محلی ۳ روز، آروان ۱۴ روز و آخرین نسخه هر هفته و ماه تقویمی UTC تا ۸ هفته و ۶ ماه شامل دوره جاری، حداقل ۳ نسخه اخیر در آروان. فقط بکاپ‌های ثبت‌شده پس از موفقیت، بدون دست‌زدن به نسخه‌های قدیمی ناشناخته. اعلان خصوصی برای تنها تأییدکننده هنگام نصب با تنظیمات ثابت روت. اول نصب، دریافت پیام و اجرای واقعی بعدی را بررسی کنید. با تغییر توکن یا گیرنده، تنظیم اعلان باید به‌روزرسانی شود. موارد باز قبلی برقرارند.

### 2026-12-20 | 624b035 | تأیید نصب سیاست
کاربر دریافت پیام خصوصی آزمایشی را تأیید کرد. پس از پایان بارگذاری، SSH و systemctl فعال بودن تایمر، اجرای policy.py apply پس از موفقیت، اتصال OnFailure به سرویس اعلان و تلاش مجدد هر ۳ دقیقه با سقف ۶ شروع در ساعت را تأیید کردند. اولین اجرای زمان‌بندی‌شده ۲۰۲۶-۱۲-۲۱ ساعت 04:01:01 UTC است. خطای بررسی نسخه دوم مستقل و باز است. بکاپ جدید یا خطای عمدی ایجاد نشد. گام بعد بررسی نتیجه سرویس و Retention complete در اجرای زمان‌بندی‌شده است. فیلتر فعلی ops status متن گزارش نگهداری را نشان نمی‌دهد.

### 2026-12-20 | 624b035 | بررسی فقط‌خواندنی امنیت
SSH با حساب استقرار موفق بود. UFW در پیکربندی غیرفعال، API و مانیتورینگ روی همه رابط‌ها و مسیر Nginx محلی است. دسترسی اینترنتی مستقیم و قواعد مؤثر فعلی نیازمند تأیید هستند. پاسخ سلامت API موفق و لاگ بات تازه، ولی واحد سیستمی بات failed و enabled است. قبل از هر ری‌استارت مالک اجرای بات و سیاست راه‌اندازی کانتینر بررسی شود. گام بعد گزارش فقط‌خواندنی روت برای قواعد Docker، تنظیم مؤثر SSH و اتصالات، سپس تأیید مسیر ورود مستقل و کلید شرکت. هیچ تغییر عملیاتی انجام نشد. موارد قبلی باز هستند.

### 2026-12-20 | 624b035 | آزمایش پیشنهادی فایروال
گزارش روت UFW غیرفعال و ورود با رمز روت را تأیید کرد. فایل shiori-edge-v1.sh خارج مخزن روی سرور آماده شد. قواعد مستقل nftables قبل از DNAT و روی ورودی خارجی، آزمایش با بازگشت ۱۵ دقیقه‌ای. هنوز اعمال نشده. هش، Bash، واحد راه‌اندازی و سلامت اولیه بررسی شد. اعتبارسنجی nft نیازمند روت و داخل trial است. قدم بعد تأیید SSH جدید و مسیرهای وب، مسدودشدن دو پورت و سپس تصمیم برای ماندگاری. UFW همزمان فعال نشود. موارد قبلی بازند.

### 2026-12-20 | 624b035 | trial
کاربر trial را اجرا کرد. پس از یک timeout سه اتصال تازه SSH موفق شد. API و وب داخلی و بیرونی سالم، وضعیت ۳۰۲، لاگ بات تازه. HTTP مستقیم دو پورت timeout شد ولی TCP از تونل محلی اتصال گزارش کرد. شمارنده nft نیازمند روت است. هنوز ماندگاری تأیید نشده. اول وضعیت تایمر و قواعد زنده بررسی شود؛ بازگشت برای 12:41:08 UTC تنظیم بود.

۲۰۲۶-۱۲-۲۰ | 624b035 | گزارش روت ۱۸۳ بسته ردشده در قاعده مشترک دو پورت را نشان داد. SSH و سلامت API در ۱۲:۲۸ UTC تأیید شد. گام بعد بررسی نتیجه confirm، فعال بودن واحد برای بوت، باقی ماندن جدول و لغو تایمر بازگشت است. ماندگاری هنوز تأیید نشده.

۲۰۲۶-۱۲-۲۰ | 624b035 | پس از confirm، اتصال SSH جدید موفق، واحد فایروال enabled و قبل از شبکه و Docker، تایمر بازگشت حذف، جدول فعلی طبق گزارش روت برقرار. بوت واقعی آزمایش نشده. وب داخلی و بیرونی سالم، لاگ بات در حال به‌روزرسانی و خطای قدیمی واحد بات همچنان باز است. کلید قبلی روت با دو کلید عمومی محلی تطابق ندارد. گام بعد بررسی فقط‌خواندنی حساب مدیریتی جایگزین، مسیر بازیابی و وضعیت کانتینر بات پیش از هر تغییر SSH. تنظیمات تغییر نکرد.

۲۰۲۶-۱۲-۲۰ | 624b035 | اتصال SSH موفق، حساب مدیر جدید هنوز وجود ندارد. تصمیم پیشنهادی ایجاد حساب قفل‌رمز با کلید مستقل، آزمایش ورود پیش از اعطای sudo و الزام کلید برای همان حساب قبل از تنظیم رمز sudo است. روت و حساب استقرار تغییری نکردند. کلید تکراری روت هنوز شناسایی نشده و حساب پیش‌فرض sudo بدون رمز دارد. پس از آزمون دسترسی مدیریتی و بررسی راه‌اندازی بات، تست انتشار واقعی و ادمین دوم در اولویت هستند. موارد قبلی بازند.

۲۰۲۶-۱۲-۲۰ | 624b035 | کاربر ورود اولیه حساب مدیر را تأیید کرد. حساب هنوز عضو sudo نیست. نصب‌کننده دو مرحله‌ای خارج مخزن روی سرور آماده و bash -n و تطبیق هش موفق شد. اجرای prepare، ورود کلیدی جدید، grant، آزمون sudo با ورود مجدد و تأیید مسیر بازیابی مانده‌اند. تنظیم روت تغییر نکرد. موارد باز قبلی حفظ شوند.

۲۰۲۶-۱۲-۲۰ | 624b035 | کاربر sudo و ورود مجدد را آزمود. SSH عضویت مدیر و Match کلیدی را تأیید کرد. لاگ بات به‌روز، واحد قدیمی docker run با خروج ۱۲۵، دیپلوی قبلی restart=no. اسکریپت shiori-ops-fix-v1.sh خارج مخزن روی سرور با تطابق هش و آزمون نحوی آماده شد، اجرا نشده. گام بعد اجرای مدیریتی و بررسی ورود مجدد، وضعیت Docker و بات. در دیپلوی بعدی سیاست unless-stopped باید حفظ شود. ورود روت با رمز، کلید شرکت، حساب پیش‌فرض و بازیابی کنسول بازند.

۲۰۲۶-۱۲-۲۰ | 624b035 | کاربر موفقیت اسکریپت را اعلام کرد. SSH جدید و reload موفق، فایل تنظیمات روت موجود، سرویس قدیمی غیرفعال، Docker فعال و کانتینر بات running. سیاست ری‌استارت و تنظیمات مؤثر طبق کنترل‌های نصب و گزارش کاربر، بدون بازخوانی مستقل روت یا ریبوت. API سالم. ۵۱ تست اتوماسیون با PostgreSQL 17 مجزا موفق؛ خوشه موقت متوقف، پاکسازی پوشه توسط سیاست اجرا مسدود. SSH ویندوز دو بار timeout شد. اول اتصال ورکر و وضعیت صف و حالت عملیاتی را تأیید کنید. ارسال واقعی انجام نشد. موارد قبلی بازند.

۲۰۲۶-۱۲-۲۰ | 624b035 | اتصال ویندوز در مرحله دریافت بنر SSH دوباره timeout شد. مسیر محلی از تونل می‌گذرد و IP مشاهده‌شده روی لینوکس با قاعده قبلی ویندوز فرق دارد؛ علت قطعی نیست. ابتدا گزارش فقط‌خواندنی SSH، فایروال و پردازش ورکر را بررسی کنید. هیچ جاب یا ارسال واقعی انجام نشد.

۲۰۲۶-۱۲-۲۰ | 624b035 | گزارش ویندوز نشان داد سرویس SSH فعال است ولی IP خروجی دیده‌شده در لینوکس در فهرست مجاز نیست. علت هنوز قطعی نیست. پردازش ورکر شناسایی نشد و تنظیم پیش‌فرض تست است. نسخه سرور fb89d2c فقط در مستندات با نسخه محلی فرق دارد. ۴۳ تست محلی ورکر موفق شد. قدم بعد آزمایش موقت SSH محدود به یک مبدأ، بررسی تنظیم جداگانه Production و صف API پیش از اجراست. هیچ تغییری روی سرور اعمال نشد.

۲۰۲۶-۱۲-۲۰ | 624b035 | اتصال SSH ویندوز از مبدأ جدید با قاعده موقت و تطبیق اثرانگشت میزبان موفق شد. قانون دائمی تغییر نکرد. API از ویندوز سالم، qBittorrent فعال و Node صفر. وظیفه قابل مشاهده فقط آپدیت درخواستی بود. Trial-v2 به fb89d2c و پروفایل Administrator وابسته است؛ Run همه صف زنده را می‌گیرد، بدون بررسی صف اجرا یا آپدیت نشود. گزارش Shiori-Readiness.ps1 خارج مخزن در خانه کاربر استقرار آماده، تطبیق هش و تحلیل نحوی PS5 موفق، اجرای ادمین انجام نشده. ۲ تست محلی تأیید بات موفق. قدم بعد بررسی Check با حساب مالک، صف، وضعیت واقعی intake و راه‌اندازی خودکار است. هیچ جاب یا پیامی ارسال نشد. موارد باز قبلی حفظ شوند.

۲۰۲۶-۱۲-۲۰ | 624b035 | مسیر SSH از طریق میزبان واسط با مقصد محدود آماده شد. اتصال مستقیم پس از پایان قانون موقت timeout شد. فقط فایل نصب در خانهٔ کاربر لینوکس قرار گرفت و هش و bash -n تأیید شد. حساب واسط و قانون ویندوز هنوز نصب نشده‌اند. فعال‌سازی به مدیر هر دو سرور نیاز دارد. لانچر Production مستقل از SHA، حالت بررسی پیش‌فرض، دروازهٔ فعال‌سازی جدا و ثبت غیرفعال وظیفهٔ بوت و ورود در ورکر آماده شد. ۴۸ تست محلی ورکر موفق و نمونهٔ وظیفه در PowerShell 5.1 بدون ثبت بررسی شد. راهنمای PRODUCTION-FA.md و بستهٔ محلی Shiori-Ready آماده‌اند. تغییرات هنوز محلی و بدون استقرارند. مرحلهٔ بعد نصب و تست مسیر SSH، سپس بررسی Production با حساب مالک و تأیید صف API و اجرای مستقل qBittorrent پیش از هر فعال‌سازی. هیچ انتشار یا دریافت جاب انجام نشد. موارد قبلی بازند.

۲۰۲۶-۱۲-۲۰ | 624b035 | ورکر d936789 به main پوش و هش ریموت تأیید شد؛ ۴۸ تست ورکر موفق. ورود با کلید به حساب واسط لینوکس موفق ولی ادامه مسیر SSH به ویندوز هنوز timeout شد. مرحله بعد تأیید قانون ویندوز، بررسی نسخه و اجرای فقط Check توسط حساب مالک است. هیچ جاب یا انتشار انجام نشد.

به‌روزرسانی ۲۰۲۶-۱۲-۲۰ | اتصال کامل SSH ویندوز از مسیر واسط چند بار موفق شد. آپدیتر به‌علت محدودیت نوع فایل با STOP_REVIEW_REQUIRED در fb89d2c متوقف شد. نصب‌کنندهٔ تک‌نسخه و بررسی بدون انتشار روی ویندوز آماده و هش و نحو تأیید شد. اجرا با پروفایل مالک و ثبت نتیجه هنوز مانده است.

۲۰۲۶-۱۲-۲۰ | 624b035 | ورکر d936789 نصب و مقصدها وارد شدند. در Check پس از API و qBittorrent خطای کلی Telegram permissions رخ داد. اتصال واسط برقرار و Node صفر بود. گزارش تفکیکی تلگرام در ورکر محلی آماده و ۵۱ تست آفلاین موفق شد. اسکریپت مستقل بررسی تلگرام روی ویندوز قرار گرفت و هش و نحو تأیید شد. مرحله بعد اجرای آن با مالک و بررسی کد خطا است. تشخیص قطعی، استقرار تغییر گزارش و فعال‌سازی هنوز انجام نشده. بدون انتشار یا دریافت جاب.

۲۰۲۶-۱۲-۲۰ | 624b035 | گزارش مالک TELEGRAM CHECK OK را برای آرشیو، حساب پریمیوم، هر دو کانال و بات تأیید کرد. مقایسه کد نشان داد همان بررسی‌های تلگرام در نسخه مستقر اجرا می‌شوند ولی خطای قبلی جزئیات ندارد. از SSH ویندوز Node صفر، qBittorrent فعال و سلامت API موفق بود. اقدام بعد اجرای مجدد فقط production.ps1 -Mode Check با پروفایل مالک است. بررسی زنده کامل و علت خطای قبلی هنوز تأیید نشده‌اند. مجوز، سشن، صف و انتشار تغییر نکردند.

۲۰۲۶-۱۲-۲۰ | 624b035 | مالک موفقیت Production Check را گزارش کرد. SSH ویندوز Node صفر، فقط وظیفه آپدیت قابل مشاهده. داشبورد ۷۳ جاب شامل ۵۶ واقعی لغوشده و ۱۷ آزمایشی (۷ آماده، ۸ تکمیل، ۲ لغو)؛ مورد DRAFT_QUEUED یا AWAITING_APPROVAL نبود. صندوق ۱۰ تست و ۴ بدون شماره. هیچ جاب یا پیامی تغییر نکرد. گام بعد ثبت InstallDisabled با حساب اصلی ویندوز و تأیید Disabled و نبود نشانگر است. پیش از فعال‌سازی دوباره صف و حالت intake بررسی شود.

۲۰۲۶-۱۲-۲۰ | 624b035 | Check با موفقیت پایان یافت. InstallDisabled به علت خالی بودن مقدار Password در اتصال پارامترها متوقف شد. اصلاح محلی Get-Credential و رد ورودی خالی با شبیه‌سازی PowerShell 5.1 موفق شد. نسخه مستقل Install-Disabled-v2.ps1 در خانه کاربر استقرار ویندوز با هش یکسان و بدون خطای نحوی قرار گرفت. ثبت واقعی توسط مالک، تأیید Disabled و نبود فایل فعال‌سازی باقی است. Node صفر بود و هیچ جاب یا پیامی ارسال نشد.

۲۰۲۶-۱۲-۲۰ | 624b035 | مالک پیام Installed disabled را تأیید کرد. SSH حساب استقرار مجوز خواندن وظیفه Administrator را ندارد. Node صفر، qBittorrent یک پردازش و پورت ۸۰۸۰ در حال گوش‌دادن. نشانه‌ای در مسیرهای عمومی شروع خودکار دیده نشد، تنظیم کاربر و وظایف خصوصی نامعلوم. بات running و تست محلی archive-intake موفق؛ گزارش‌های قدیمی پیش از LIVE INTAKE OK برای تعیین وضعیت فعلی کافی نیستند. گام بعد مشاهده وضعیت وظیفه و startup از حساب مالک و خواندن فقط حالت ورودی کانتینر فعلی است. هیچ تغییری در فعال‌سازی، صف یا انتشار انجام نشد.

۲۰۲۶-۱۲-۲۰ | 624b035 | تأیید گزارش مالک و تطبیق کد: وظیفه ورکر غیرفعال، بدون نشانگر فعال‌سازی و Node؛ دو محرک بوت و ورود ثبت شده‌اند. qBittorrent جاری است اما ورودی خودکار، وظیفه و سرویس یافت نشد. محیط بات در حالت تست است و حتی زیرنویس بدون برچسب به مسیر تست می‌رود. علت تغییر حالت مشخص نیست. قدم بعد طراحی و تأیید شروع مستقل دانلود و سپس بررسی پیکربندی ماندگار بات بدون فعال‌سازی انتشار است. هیچ تغییر عملیاتی یا ارسالی انجام نشد.

۲۰۲۶-۱۲-۲۰ | 624b035 | SSH تأیید کرد qBittorrent در نشست کاربر اجراست، پورت وب روی همه رابط‌ها شنونده و Node صفر بود. اسکریپت آماده بوت مستقل و گزارش خواندنی تاریخچه حالت بات روی دو سرور منتقل و صحت فایل‌ها کنترل شد. آزمایش قبلی بات متغیر را فقط هنگام ساخت کانتینر تغییر می‌داد و امکان restore داشت. علت دقیق نیاز به گزارش مدیر دارد. مرحله بعد نصب وظیفه دانلود با مالک، بررسی گزارش Docker و در آینده تأیید بوت واقعی. تغییری در حالت ورکر یا بات و انتشار انجام نشد.

۲۰۲۶-۱۲-۲۰ | 624b035 | خروجی مدیر به پیام نرسید. از SSH پردازش قبلی دانلود و شنونده ۸۰۸۰ برقرار، Node صفر و مشاهده وظیفه جدید با حساب استقرار ممنوع بود. بات 34e9b8b فعال، سرویس قدیمی غیرفعال، بدون برچسب Compose. فایل Compose مخزن الگوی جداگانه است. آزمایش حالت زنده با override زمان ساخت انجام شده بود. مرحله بعد دریافت گزارش زمان ساخت و تغییر نام کانتینرها و تأیید ثبت وظیفه است. تغییری در سرویس یا انتشار انجام نشد.

۲۰۲۶-۱۲-۲۰ | 624b035 | گزارش مالک ثبت وظیفه بوت qBittorrent را تأیید کرد. پردازش جاری حفظ شد و بوت واقعی آزموده نشده است. در ۱۸ دسامبر ساعت ۱۰:۰۳ UTC کانتینر آزمایشی دریافت واقعی متوقف و همان بات قبلی تست دوباره راه‌اندازی شد؛ هویت عامل مشخص نیست. اسکریپت آماده‌سازی Compose روی لینوکس منتقل و هش و نحو پایتون تأیید شد. اتصال تست اضافی schema قطع شد. اجرای مدیریتی و بررسی تطابق و صف پیش از تعویض مانده است. بات در تست حفظ شود و از اجرای هم‌زمان دو نمونه خودداری شود. هیچ سرویس یا صف تغییر نکرد.

۲۰۲۶-۱۲-۲۰ | 624b035 | طبق گزارش مالک، تطابق Compose و حالت تست و خالی بودن سه صف تأیید شد. بررسی SSH بات قبلی، سلامت API و توقف ورکر را نشان داد. حساب استقرار به Docker و پوشه آماده‌سازی دسترسی ندارد. ذخیره اسکریپت تعویض مسدود شد. تعویض اجرا نشده و انتشار انجام نشد. گام بعد اجرای مدیریتی تعویض پس از بررسی مجدد صف و سپس کنترل تک‌نمونه بودن بات، حالت تست و سلامت API است.

۲۰۲۶-۱۲-۲۰ | 624b035 | SSH انتقال بات 34e9b8b به shioritelbot/bot، غیرفعال بودن سرویس قدیمی، یک شروع بدون خطای مشهود، سلامت API و اجرای qBittorrent بدون Node را تأیید کرد. تطابق محیط و حالت تست و صف خالی فقط طبق موفقیت اسکریپت مالک هنگام تعویض است. دسترسی مستقیم به صف، محیط و وظایف ویندوز نبود. تست محلی API ۴۳ موفق و ۸ آزمون PostgreSQL اجرا نشده (ساخت نمونه موقت مسدود شد)، بات ۳ و ورکر با تغییرات محلی ۵۱ موفق. هیچ انتشار یا فعال‌سازی انجام نشد. بعدی اجرای آزمون‌های پایگاه ایزوله و بازبینی تازه صف و حالت تست پیش از تست سرتاسری است.

۲۰۲۶-۱۲-۲۰ | 624b035 | آزمون ایزوله PostgreSQL 17 با رمز موقت روی loopback انجام و نمونه متوقف شد. هر ۵۱ آزمون API شامل ۸ مورد انتشار و هر ۵۱ آزمون محلی ورکر موفق شد. پاک‌سازی پوشه موقت مسدود شد. GitHub و HEAD ورکر d936789 هستند. تغییرات محلی تشخیص خطای تلگرام و ثبت وظیفه هنوز در GitHub نیستند. آخرین گزارش نصب ویندوز همین نسخه است ولی SSH اجازه بازخوانی کد نداد. qBittorrent فعال و Node غایب بود. هیچ انتشار و استقرار انجام نشد. گام بعد بررسی نسخه و تغییرات ویندوز با حساب مالک و صف زنده پیش از فعال‌سازی است.

۲۰۲۶-۱۲-۲۰ | 624b035 | ورکر 469a8dd روی main پوش شد. هر ۵۱ تست ورکر و ۵۱ تست API با PostgreSQL محلی موفق شدند. به‌روزرسانی خودکار ویندوز تغییر PowerShell را نمی‌پذیرد. اسکریپت دستی نسخه روی ویندوز از نظر هش و نحو تأیید شد. استقرار مالک، کنترل نشست و صف زنده باقی است. ورکر متوقف ماند و هیچ انتشاری انجام نشد.

۲۰۲۶-۱۲-۲۰ | 237d2fe | مالک موفقیت نصب 469a8dd و تطبیق فایل‌ها را گزارش کرد. SSH ویندوز Node صفر و qBittorrent فعال، دسترسی مستقیم به کد و وظیفه محدود. بات Compose و API سالم از نظر اجرا. داشبورد ۸۰ جاب، ۵۶ واقعی لغو، تست ۱۴ آماده، ۸ تکمیل و ۲ لغو. برای فصل سوم Ranma قسمت‌های ۱۰ تا ۱۲ هرکدام دو جاب تست آماده با شناسه متفاوت در دو نوبت ثبت شد. لاگ ارسال فایل خطای ۴۰۰ موضوع پیام مستقیم کانال دارد. ۵۱ تست API با PostgreSQL موقت (متوقف شد)، ۳ بات و ۵۱ ورکر موفق. هیچ اقدام زنده یا ارسال انجام نشد. بعدی بررسی تکرار بین دو نوبت، صف پیام و پیش‌نویس مستقل و خطای ارسال، پیش از روشن کردن ورکر.

۲۰۲۶-۱۲-۲۱ | 237d2fe | اصلاح محلی API و بات برای Ranma فصل سوم ۱۰ تا ۱۲. تکرار هم‌پسوند با file_id متفاوت در PostgreSQL بازتولید شد؛ علت دقیق رخداد زنده بدون شناسه‌های قبلی قطعی نیست. بات file_unique_id را در متادیتا می‌فرستد. API در تست ELIGIBLE هم‌نام را جفت می‌کند (حتی اصلاح هم‌نام، بدون تعویض منبع) و در واقعی شناسه پایدار یا قبلی لازم است. مسیر دریافت فایل و پک محدود به خصوصی مالک شد. راهنمای لینک در موضوع پیام مستقیم کانال بدون بازتاب کلید. ۵۲ تست API روی PostgreSQL موقت متوقف‌شده و تست‌های archive-intake و production-review بات موفق. پوش، استقرار، تغییر صف، اجرا و ارسال زنده انجام نشد. بعدی بازبینی و استقرار API و بات، بررسی شش جاب موجود قبل از راه‌اندازی و تست کنترل‌شده است.

۲۰۲۶-۱۲-۲۱ | 237d2fe | آماده انتشار اصلاحات جفت‌سازی API و بات و محدود کردن دانلود به خصوصی. بازآزمایی ۵۲ تست API روی PostgreSQL جدا و archive-intake و production-review بات موفق. دسترسی SSH فقط بررسی سرویس‌ها را برای این دیپلوی مجاز می‌کند. تأیید نسخه‌های مستقر، حفظ حالت تست، بررسی صف و سپس لغو فقط سه ردیف آزمایشی تکراری Ranma باقی است. ورکر را اجرا نکنید.

۲۰۲۶-۱۲-۲۱ | b9ad388 | SSH نسخه فعال API b9ad388 و بات 1043415، سلامت API و شروع بات را تأیید کرد. حالت تست طبق نتیجه اسکریپت تأییدشده مالک بود؛ دسترسی مستقیم به محیط بات نبود. از داشبورد فقط سه جاب تست نوبت دوم فصل سوم Ranma قسمت‌های ۱۰ تا ۱۲ لغو شد. از ۸۰ رکورد، ۱۱ تست آماده شامل سه اصلی باقی ماند و جاب واقعی فعال صفر بود. ورکر اجرا نشد و ارسالی انجام نشد. بعدی راستی‌آزمایی تکرار با ورکر خاموش، تعیین تکلیف صف تست و بررسی تأیید خصوصی و ادمین دوم پیش از انتشار است.

۲۰۲۶-۱۲-۲۱ | b9ad388 | به درخواست مالک، ادامه اتوماسیون و ۱۱ جاب تست فعلاً متوقف بمانند. بازگشت به داشبورد. بررسی کد نشان داد مسیر پیش‌نمایش MAL و کلاینت امتیاز AniList موجود است. اولویت پیشنهادی بعدی فرم ثبت انیمه با پیش‌نمایش AniList در API و اعمال انتخابی در پنل، سپس زمان پخش و تأخیرها. این مرحله فقط بررسی بود، تست اجرایی انجام نشد. لوگوی محلی را حفظ کنید.

۲۰۲۶-۱۲-۲۱ | b9ad388 | بررسی فقط‌خواندنی فرم جدید و پنج تب ویرایش و سه زیربخش فایل‌ها روی Ranma فصل سوم، همراه کد و مستندات AniList. قبل از بارگیری تب، شمارنده قسمت و مترجم اشتباهاً صفر بود و بعد به ۱۲ و ۱ رسید. ثبت MAL فعلی رکورد می‌سازد، ذخیره اطلاعات و روابط چند درخواست دارد. پیشنهاد برای بررسی مالک: پیش‌نمایش بی‌اثر AniList در API و اعمال انتخابی در فرم، حفظ اسلاگ و قالب، اصلاح شمارنده و ذخیره و سپس همگام‌سازی زمان پخش. هیچ تغییری در کد و داده، تست نوشتن یا بیلد انجام نشد. موبایل و نقش محدود بررسی عملی نشدند. گام بعد تصمیم طرح است. توقف اتوماسیون و حفظ لوگو برقرار است.

۲۰۲۶-۱۲-۲۱ | مبنا b9ad388 | مسیر احراز هویت‌شده POST /api/v1/anime-admin/anilist/preview با بدنه {"input":209872} یا لینک انیمه اضافه شد. فقط خواندن کاتالوگ. fields پیشنهادهای تب اول و اسلاگ‌های تطبیق‌یافته، genres و studios شامل matched/unmatched/ambiguous، existing و identity_conflict برای کنترل تکرار و warnings برای داده ناقص. در پنل فیلد خالی را به معنی حذف نگیرید و مقادیر دستی را بدون انتخاب کاربر عوض نکنید. تاریخ شروع/پایان منبع و زمان پخش بعدی تهران جدا هستند. بدون مهاجرت، تغییر داشبورد یا دیپلوی. بیلد، lint دو فایل جدید و ۶۷ تست شامل ۸ تست پیش‌نمایش و تراکنش فقط خواندنی PostgreSQL محلی موفق. سرور آزمایشی متوقف شد. درخواست واقعی Ranma از لینوکس موفق، DNS محلی AniList و پاسخ زنده Jikan ناموفق. تست HTTP با منابع شبیه‌سازی‌شده بود. گام بعد اتصال پیش‌نمایش به فرم و تست واقعی پس از دیپلوی. همگام‌سازی دوره‌ای و ذخیره موارد جدید در این مرحله نیست. اتوماسیون همچنان متوقف است.

## 2026-12-21 | b9ad388
داشبورد محلی f9776ea با تغییرات جدید به قرارداد anilist/preview متصل شد. کد API در این مرحله تغییر نکرد. درخواست عادی محلی ناموفق بود اما با fetch در واسط آزمایشی خارج مخزن و کاتالوگ خالی، عنوان Ranma برای 209872 دریافت شد. گام بعدی تست احرازشده از فرم و بررسی مسیر واقعی API قبل از دیپلوی است.

## 2026-12-21 | b9ad388 | تحویل شرکت
پیش‌نمایش فقط خواندنی AniList و مسیرهای MAL برای داشبورد. سرویس عمومی قدیمی Jikan تعطیل شده (github.com/jikan-me/jikan-rest/issues/613). پیش‌فرض jikan.lucashdo.com/v1 با پشتیبانی از JIKAN_BASE_URL خصوصی نسخه ۴. جست‌وجو با فیلتر رده‌بندی محلی، تطبیق شناسه و امتیاز. Ranma 209872 / 63801 یکشنبه ۰۰:۵۵ ژاپن معادل شنبه ۱۹:۲۵ تهران است. تاریخ‌های تهران 2026-10-03 و 2026-12-19 حفظ شدند. تبدیل AniList با زمان واقعی اولین و آخرین قسمت و MAL با روز و ساعت هفتگی منطبق انجام می‌شود. بدون شواهد تاریخ تقویمی حفظ می‌شود. برنامهٔ هفتگی MAL برای تأخیرهای خاص قطعیت ندارد.
بیلد API موفق، ۱۸ تست موفق و یک تست اختیاری PostgreSQL اجرا نشد. Jikan Edge روی لینوکس و لوکال جواب داد. در فرم محلی با کاتالوگ واقعی، جست‌وجوی Trigun و لینک و شناسه و جلوگیری از تکرار Ranma بررسی شد. امتیاز MAL از هر دو مسیر برگشت. داده‌ای ذخیره نشد. واسط موقت محلی برای AniList از fetch با TLS استفاده کرد چون DNS این سیستم آدرس خصوصی می‌دهد و کلاینت اصلی آن را نمی‌پذیرد. واسط جزو مخزن نیست.
فردا master هر دو پروژه API و dash را بگیر. ابتدا اجرای مستقیم کلاینت AniList را در محیط مقصد و سپس پیش‌نمایش احرازشده را بدون ذخیره بررسی کن. دیپلوی دستی انجام نشده. در صورت تأیید ابتدا API سپس داشبورد. ورکر و انتشار همچنان متوقف بمانند.

## 2026-12-21 | رفع تداخل پیش‌نمایش AniList
مبنا 87af74c و داشبورد در 56d9c94. مقایسه شناسه عددی و متن ده‌دهی معادل در تطبیق AniList و MAL اصلاح شد. فهرست موجود برای تشخیص تکراری در ثبت حفظ می‌شود. ۱۱ تست anilist-preview موفق و تست اختیاری PostgreSQL اجرا نشد. بیلد موفق بود.
پیش از اصلاح، روی نسخه فعال، ثبت Trigun با هر دو منبع و ویرایش MAL موفق بود ولی ویرایش AniList برای Ranma به خودش ارجاع می‌داد. نوع دادهٔ زنده تأیید نشده. اصلاحات محلی هنوز مستقر نشده‌اند. گام بعد آزمون هر دو نسخه اصلاح‌شده با شناسه 209872 در ویرایش و ثبت بدون ذخیره است. موارد باز قبلی برقرارند و اتوماسیون تغییری نکرده است.

## 2026-12-21 | تأیید پس از استقرار
نسخه‌های API 23f53bf و داشبورد acf6cc3 روی master پوش شدند. انتشار هر دو ایمیج، نسخه‌های فعال از SSH و سلامت API تأیید شد. پیش‌نمایش AniList با 209872 در فرم ثبت رکورد Ranma موجود را نشان داد و مانع ورود تکراری شد. در ویرایش همان رکورد، جدول پیشنهادها بدون تداخل باز شد. هیچ پیشنهادی اعمال یا ذخیره نشد و زمان ویرایش ثابت ماند. تست ذخیره خارج از محدوده بود. گام بعد در صورت نیاز آزمون ذخیره در محیط جداست. سایر موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۲۱ — ذخیرهٔ انتخابی و برنامهٔ طراحی

مبنای API برابر 37e5faf و داشبورد 86e0ef1 بود. در داشبورد scripts/test-selective-import.cjs و docs/dashboard-ux-plan.md اضافه شدند. بیلد داشبورد موفق بود. در CMD با React و JSDOM، سرویس upsertAnime و مخزن شبیه‌سازی‌شده روی PGlite، شش حالت عادی ثبت، ویرایش خلاصه و افزودن روابط برای AniList و MAL پاس شدند. اجرای کامل ۶ شکست از ۱۲ داشت. در هر دو منبع عنوان ویرایش هم‌زمان بازنویسی شد، انکد و وضوح خالی پیش‌فرض گرفتند و ساعت دارای ثانیه مانع ذخیره شد. در ویرایش خلاصه هم استودیو و مجموعه ارسال شدند.

تغییر اجرایی و دیپلوی انجام نشد. منابع بیرونی، HTTP، ORM و تراکنش واقعی و نمایش تعاملی همهٔ صفحات تأیید نشده‌اند. گام اول بعدی پیاده‌سازی ارسال تغییرات در داشبورد و کنترل نسخه در API و تکرار آزمون روی پایگاه مجزاست. سایر موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۲۱ — اصلاح سه مورد P0 ذخیرهٔ انیمه

مبنای API برابر 37e5faf و داشبورد 86e0ef1 است. مسیر POST /anime-admin/anime/save-edit برای فرم ثبت و ویرایش اضافه شد. داشبورد در ویرایش فقط تفاوت با دادهٔ بارگذاری‌شده را می‌فرستد. API فیلدهای تغییرکرده را با مبنا مقایسه می‌کند و اطلاعات، ژانر، استودیو و مجموعه را در تراکنش SERIALIZABLE ذخیره می‌کند. ثبت جدید از همان فرم شناسهٔ ثابت دارد و تلاش دوباره پس از ثبت موفق، رکورد دوم نمی‌سازد. دیپلوی به ترتیب API و سپس داشبورد انجام شود.

بیلد هر دو پروژه و هر ۱۲ سناریوی CMD در اسکریپت scripts/test-selective-import.cjs موفق بود. سه بررسی تکمیلی تعارض یک فیلد، بازگشت کامل پس از خطای مجموعه و جلوگیری از ثبت تکراری هم پاس شدند. ۱۱ تست موجود ماژول anime-admin پاس شدند و تست اختیاری PostgreSQL اجرا نشد. فرم React، سرویس API و تراکنش PGlite اجرا شدند. مسیر HTTP، منابع بیرونی و مخزن ORM در اسکریپت شبیه‌سازی شده‌اند. Docker Desktop در دسترس نبود. گام اول بعدی تأیید مسیر احرازشده روی PostgreSQL مجزا با شِمای واقعی و دو نشست است. داده‌های عملیاتی و استقرار دست‌نخورده‌اند. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۲۱ — تأیید P0 با PostgreSQL و دو نشست ادمین

مبنای API برابر 37e5faf و داشبورد 86e0ef1 بود. در PostgreSQL جدا، شِما از مدل‌های واقعی TypeORM ساخته شد. هر دو نشست از مسیر ورود NestJS صادر شدند. هر ۱۲ سناریوی ذخیرهٔ انتخابی AniList و MAL از HTTP احرازشده پاس شدند. مقادیر قدیمی مجاز، روابط موجود و تغییر مستقل ادمین دیگر حفظ شدند. خطای تعارض، بازگشت کامل پس از نقض کلید خارجی، پاک‌کردن عمدی و تلاش دوباره بدون ثبت تکراری هم تأیید شدند. ستون‌های ویدیو NOT NULL هستند و حالت قدیمی از طریق رشتهٔ خالی آزمایش شد. بازنویسی شناسهٔ آخرین ویرایشگر توسط رابطهٔ قبلی TypeORM اصلاح شد.

بیلد هر دو پروژه، ۱۲ سناریوی فرم با JSDOM، ۱۱ تست ماژول anime-admin و ۳ تست تشخیص رکورد تکراری پاس شدند. آزمون جداگانهٔ اختیاری پیش‌نمایش PostgreSQL در Jest اجرا نشد. داده و پیشنهاد منابع ساختگی بودند و سرویس‌های عملیاتی در محیط آزمایش بالا نیامدند.

برای بازتولید با CMD، روی کانتینر موقت PostgreSQL با نام پایگاه shiori_anime_edit_test و آدرس 127.0.0.1:55374 ابتدا npm run build و سپس node scripts/test-anime-edit-postgres.cjs را اجرا کنید. اسکریپت فقط پایگاه خالی می‌پذیرد. PostgreSQL محلی نسخهٔ 17.10 بود؛ دریافت ایمیج 18 از Docker Hub با 403 روبه‌رو شد. هشدار سازگاری pg دربارهٔ کوئری‌های هم‌زمان روی یک اتصال برای نسخهٔ 9 ثبت شد. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۲۱ — تأیید P0 پس از دیپلوی و شروع P1

GitHub Actions هر دو ایمیج را منتشر کرد. نسخه‌های فعال از SSH تأیید شدند. API در 2c1d802 و داشبورد در 1e70d22 بود. سلامت API تأیید شد. پیش‌نمایش AniList 209872 و MAL 63801 در فرم ثبت هر دو Ranma1/2 Season 3 را به‌عنوان رکورد موجود نشان دادند و اعمال را مسدود کردند. در فرم ویرایش هر دو پیش‌نمایش مقایسهٔ فعلی و پیشنهادی را نمایش دادند. هیچ پیشنهادی اعمال یا ذخیره نشد. مقدارهای فرم و زمان آخرین ویرایش ثابت ماندند.

گام بعد ادامهٔ P1 داشبورد روی همین قرارداد ذخیره است. در این نوبت کد API تغییر نکرد. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۲۱ — اتصال فایل قسمت و نمایش کاور ثبت

API مبنا 2c1d802. تنها اسکریپت تست HTTP گسترش یافت. روی PostgreSQL 17 محلی و شِمای واقعی، افزودن قسمت، اتصال به ردیف بدون فایل و جایگزینی فایل روی همان شناسه تأیید شد. ردیف هم‌شمارهٔ فصل دیگر دست‌نخورده ماند. تعداد UserNotification و TelegramDmOutbox و ChannelPostDraft ثابت بود. ۱۲ سناریوی انتخابی هم موفق بودند. گام اول بعدی افزودن سناریوهای اتصال گروهی به همین پایگاه مجزاست.

تغییرات محلی هستند. داده‌ها، نشست‌ها و فایل‌های آزمون ساختگی بودند. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۲۱ — دیپلوی کاور و تعویض فایل و آزمون اتصال گروهی

داشبورد 4d1944d با CMD پوش شد. اجرای GitHub Actions به شمارهٔ 50760036656 موفق بود و نسخهٔ فعال از SSH تأیید شد. کاور موجود ۸۰۰×۴۵۰ در فرم ثبت واقعی در عرض ۳۶۰ و ۱۴۴۰ کامل دیده شد. پیش‌نمایش تعویض برای قسمت ۱۲ Ranma، فایل فعلی و فایل آزمایشی قسمت ۱۱ را کنار مقصد نشان داد. فرم‌ها بدون ذخیره بسته شدند.

مرحلهٔ اتصال گروهی در API محلی است. درج تکراری با ON CONFLICT DO NOTHING از شکست تراکنش جلوگیری می‌کند. با ایندکس واقعی تولید در PostgreSQL محلی، قسمت تکراری دست نخورده ماند و قسمت بعدی ثبت شد. تعداد اعلان، پیام و پیش‌نویس ثابت ماند. بیلد و اسکریپت HTTP پاس شدند.

گام بعدی هماهنگ‌کردن استقرار API و داشبورد برای اتصال گروهی و تأیید نسخهٔ فعال است. پس از آن مدیریت پک‌ها در اولویت است. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۲۱ — سیستم خانه، مبنا d79293d
چهار کامیت master دریافت شد. نسخهٔ فعال API و داشبورد af76547 از SSH و سلامت HTTP تأیید شد. کد API تغییر نکرد. داشبورد محلی نمایش آخرین پاسخ و زمان به‌روزرسانی جاب را جدا کرد. updated_at زمان آخرین تغییر رکورد است و لزوماً زمان تغییر state نیست. گام بعد بررسی زمان انتقال وضعیت از رویدادها با توجه به محدودیت ۱۰۰ رویداد اول getJob است. داده و صف تغییر نکردند. موارد باز قبلی برقرارند.

## ۲۰۲۶-۱۲-۲۱ | d79293d
getJob اکنون ۱۰۰ رویداد آخر را به ترتیب زمانی و state_changed_at را از آخرین انتقال واقعی می‌دهد. برای بیش از ۱۰۰ گزارش پیشرفت متوالی، انتقال جدا خوانده می‌شود. داشبورد محلی af76547 مصرف‌کننده است. بیلد و ۴۴ تست اتوماسیون موفق، ۹ تست اجرا نشد. تست رویدادها با مخزن شبیه‌سازی‌شده بود. گام بعد بررسی با PostgreSQL و داشبورد در محیط جداست. داده و صف واقعی و استقرار تغییر نکردند. موارد قبلی بازند.

## ۲۰۲۶-۱۲-۲۱ | مبنا d79293d
تست یکپارچه روی PostgreSQL 17 جدا با ۱۱۰ رویداد، ترتیب ۱۰۰ رویداد آخر و زمان انتقال خارج از صفحه را تأیید کرد. ۵۴ تست اتوماسیون بدون رد یا پرش و بیلد موفق بودند. دیتابیس آزمایش متوقف شد. هم‌زمان با داشبورد مبتنی بر af76547 تغییرات خواندن جاب منتشر می‌شوند. گام بعد بررسی نسخه‌های فعال و پیش‌نمایش اعلان بدون ارسال است.

## ۲۰۲۶-۱۲-۲۱ | 8bcfb17
GitHub Actions 50830902323 و داشبورد 946a115 در 50830915113 موفق شدند. هر دو نسخه با SSH و سلامت API تأیید شدند. تست قبلی با PostgreSQL محلی ۵۴ از ۵۴ موفق بود.
مرحلهٔ محلی اعلان شامل POST /notifications-admin/notify-episode/preview برای نام و شمارش مجزای صندوق و تلگرام با همان ترجیحات مسیر ارسال است. هیچ پیام یا نوشتهٔ واقعی ایجاد نشد. بیلد و شش تست اعلان پاس شدند. در اجرای ترکیبی بدون PostgreSQL تعداد ۵۰ موفق و ۱۰ پرش بود. گام بعد اتصال تأیید قسمت به مجموعهٔ گیرندگان و بررسی تغییر مخاطب پیش از ارسال، سپس تست یکپارچه جدا و استقرار API پیش از پنل است.

## 2026-12-21 | 8bcfb17
تأیید یک‌بارمصرف پنل به گیرندگان دقیق هر کانال و محتوای قسمت وابسته شد. اعتبار پنج دقیقه در حافظهٔ همان پردازه است. مسیر داخلی اتوماسیون پس از تأیید مستقل ماند. بیلد و ۶۰ تست اعلان و اتوماسیون با دیتابیس جدا پاس شد. پس از تقویت آزمون انقضا و تأیید همزمان، هر ۶ تست اعلان مجدد پاس شد. ارسال واقعی انجام نشد. گام بعد تطبیق نسخهٔ مستقر با پنل و بررسی فقط خواندنی پیش‌نمایش است. برای چند نمونهٔ API ذخیره‌سازی مشترک لازم است.

## 2026-12-21 | 07ddcb7
بازطراحی محلی پنل بر مبنای 0120d68 از قرارداد فعلی تاریخچه و قالب کانال استفاده می‌کند. کد API تغییر نکرد. بیلد و آزمون مرورگر پنل با داده ساختگی موفق بود. اتصال واقعی و ارسال آزموده نشد. در ادامه برای جستجوی کل سوابق به جای صفحات بارگذاری‌شده، نیاز به فیلتر سمت سرور را بررسی کنید.

## 2026-12-21 | 07ddcb7
پنل محلی مبتنی بر 0120d68 با داده واقعی سرویس فعلی، دو صفحهٔ تاریخچه و پیش‌نمایش قسمت ۱۰ Chitose را با موفقیت خواند. تغییری در API لازم نبود. تست تحویل و ذخیره انجام نشد. بعدی بررسی نسخهٔ مستقر پنل است.

## 2026-12-22 | 9f4794d
در بازبینی گزارش UX داشبورد 35f5329، تغییر کد یا آزمون API انجام نشد. سرویس مستقر 07ddcb7 است. مرحله بعد پیش از تغییر پنل، بررسی قرارداد شمارش و عملیات نظرات و گزارش‌هاست. فیلتر سراسری اعلان‌ها همچنان باز است.

۲۰۲۶-۱۲-۲۲ | 9f4794d | پایان جلسه و همگام‌سازی مستندات. نقطه ادامه در docs/dashboard-ux-plan.md داشبورد ثبت شد. ابتدا مسیر حذف نظر و شمارندهٔ گزارش‌ها بررسی شود. تست واقعی انتشار همچنان معوق است. بررسی تغییرات Git انجام شد. کد اجرایی تغییر نکرد و تست اجرایی جدیدی انجام نشد.
