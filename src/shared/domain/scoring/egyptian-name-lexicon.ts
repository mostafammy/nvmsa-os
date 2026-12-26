/**
 * Egyptian Arabic <-> Latin / Franco-Arabic canonical name lexicon.
 *
 * Strictly preserves distinct Egyptian names:
 *   - عمرو ('amr') vs عمر ('omar')
 *   - محمد ('mohamed') vs محمود ('mahmoud')
 *   - علي ('ali') vs علاء ('alaa')
 *   - سارة ('sara') vs إسراء ('esraa')
 */
interface NameLexiconEntry {
  readonly canonical: string;
  readonly arabic: string;
  readonly variants: readonly string[];
}

const LEXICON_ENTRIES: readonly NameLexiconEntry[] = [
  // Compound "Abd-" names
  { canonical: 'abdelrahman', arabic: 'عبدالرحمن', variants: ['عبدالرحمان', 'abdelrahman', 'abdulrahman', 'abdalrahman', 'abdelrhman'] },
  { canonical: 'abdallah', arabic: 'عبدالله', variants: ['عبدالله', 'abdallah', 'abdullah', 'abdalla', 'abdulla'] },
  { canonical: 'abdelaziz', arabic: 'عبدالعزيز', variants: ['عبدالعزيز', 'abdelaziz', 'abdulaziz', 'abdaziz'] },
  { canonical: 'abdelhamid', arabic: 'عبدالحميد', variants: ['عبدالحميد', 'abdelhamid', 'abdulhamid', 'abdelhameed'] },
  { canonical: 'abdelkarim', arabic: 'عبدالكريم', variants: ['عبدالكريم', 'abdelkarim', 'abdulkarim', 'abdelkareem'] },
  { canonical: 'abdelfattah', arabic: 'عبدالفتاح', variants: ['عبدالفتاح', 'abdelfattah', 'abdulfattah', 'abdelfatah'] },
  { canonical: 'abdelmeguid', arabic: 'عبدالمجيد', variants: ['عبدالمجيد', 'abdelmeguid', 'abdelmageed', 'abdulmajid'] },
  { canonical: 'abdelhady', arabic: 'عبدالهادي', variants: ['عبدالهادي', 'abdelhady', 'abdelhadi', 'abdulhadi'] },
  { canonical: 'abdelnasser', arabic: 'عبدالناصر', variants: ['عبدالناصر', 'abdelnasser', 'abdulnasser', 'abdelnaser'] },
  { canonical: 'abdelsalam', arabic: 'عبدالسلام', variants: ['عبدالسلام', 'abdelsalam', 'abdulsalam'] },
  { canonical: 'abdelkhalek', arabic: 'عبدالخالق', variants: ['عبدالخالق', 'abdelkhalek', 'abdulkhaliq', 'abdelkhaliq'] },
  { canonical: 'abdelmonem', arabic: 'عبدالمنعم', variants: ['عبدالمنعم', 'abdelmonem', 'abdelmoneim', 'abdulmoneim'] },
  { canonical: 'abdelwahab', arabic: 'عبدالوهاب', variants: ['عبدالوهاب', 'abdelwahab', 'abdulwahab'] },
  { canonical: 'abdelraouf', arabic: 'عبدالرؤوف', variants: ['عبدالرؤوف', 'عبدالروف', 'عبدالرءوف', 'abdelraouf', 'abdulraouf'] },
  { canonical: 'abd', arabic: 'عبد', variants: ['عبد', 'abd', 'abdel', 'abdul'] },
  { canonical: 'abubakr', arabic: 'ابوبكر', variants: ['ابوبكر', 'abubakr', 'abobakr', 'aboubakr'] },
  { canonical: 'noureldin', arabic: 'نورالدين', variants: ['نورالدين', 'noureldin', 'noureddine', 'noureddin', 'noreldin'] },
  { canonical: 'seifeldin', arabic: 'سيفالدين', variants: ['سيفالدين', 'seifeldin', 'saifeldin', 'seifeddine'] },
  { canonical: 'salahuddin', arabic: 'صلاحالدين', variants: ['صلاحالدين', 'salaheldin', 'salahuddin', 'salaheddine'] },
  { canonical: 'alaaeldin', arabic: 'علاءالدين', variants: ['علاءالدين', 'alaaeldin', 'alaaeddine', 'alaaeldeen'] },
  { canonical: 'gamaleldin', arabic: 'جمالالدين', variants: ['جمالالدين', 'gamaleldin', 'jamaluddin'] },

  // Male given & father names
  { canonical: 'mohamed', arabic: 'محمد', variants: ['محمد', 'mohamed', 'mohammed', 'muhammad', 'mohamad', 'muhammed', 'mohammad', 'mhmd', 'm7md'] },
  { canonical: 'mahmoud', arabic: 'محمود', variants: ['محمود', 'mahmoud', 'mahmud', 'mahmod', 'm7moud', 'm7mod'] },
  { canonical: 'ahmed', arabic: 'احمد', variants: ['احمد', 'ahmed', 'ahmad', 'a7med', 'a7md'] },
  { canonical: 'ali', arabic: 'علي', variants: ['علي', 'ali', 'aly', '3li', '3ly'] },
  { canonical: 'amr', arabic: 'عمرو', variants: ['عمرو', 'amr', '3mr', 'amro'] },
  { canonical: 'omar', arabic: 'عمر', variants: ['عمر', 'omar', 'umar', '3omar', '3mr'] },
  { canonical: 'mostafa', arabic: 'مصطفي', variants: ['مصطفي', 'مصطفى', 'mostafa', 'mustafa', 'moustafa', 'mustapha'] },
  { canonical: 'youssef', arabic: 'يوسف', variants: ['يوسف', 'youssef', 'yousef', 'yusuf', 'yousif', 'yousuf', 'yossef'] },
  { canonical: 'khaled', arabic: 'خالد', variants: ['خالد', 'khaled', 'khalid', '5aled'] },
  { canonical: 'tarek', arabic: 'طارق', variants: ['طارق', 'tarek', 'tariq', 'tareq', '6arek'] },
  { canonical: 'ibrahim', arabic: 'ابراهيم', variants: ['ابراهيم', 'ibrahim', 'ebrahim', 'ibraheem'] },
  { canonical: 'ismail', arabic: 'اسماعيل', variants: ['اسماعيل', 'ismail', 'esmail', 'ismaeel'] },
  { canonical: 'islam', arabic: 'اسلام', variants: ['اسلام', 'islam', 'eslam'] },
  { canonical: 'ziad', arabic: 'زياد', variants: ['زياد', 'ziad', 'zeyad', 'zyad'] },
  { canonical: 'hossam', arabic: 'حسام', variants: ['حسام', 'hossam', 'hosam', 'husam'] },
  { canonical: 'kareem', arabic: 'كريم', variants: ['كريم', 'kareem', 'karim', 'karem'] },
  { canonical: 'hassan', arabic: 'حسن', variants: ['حسن', 'hassan', 'hasan', '7asan', '7assan'] },
  { canonical: 'hussein', arabic: 'حسين', variants: ['حسين', 'hussein', 'husein', 'hossein', 'hussien', 'hosny_no'] },
  { canonical: 'hosny', arabic: 'حسني', variants: ['حسني', 'hosny', 'hosni', 'husni'] },
  { canonical: 'hany', arabic: 'هاني', variants: ['هاني', 'hany', 'hani'] },
  { canonical: 'hamdy', arabic: 'حمدي', variants: ['حمدي', 'hamdy', 'hamdi', '7amdy'] },
  { canonical: 'sameh', arabic: 'سامح', variants: ['سامح', 'sameh', 'same7', 'samih'] },
  { canonical: 'seif', arabic: 'سيف', variants: ['سيف', 'seif', 'saif', 'sayf'] },
  { canonical: 'yasser', arabic: 'ياسر', variants: ['ياسر', 'yasser', 'yaser', 'yasir'] },
  { canonical: 'wael', arabic: 'وائل', variants: ['وائل', 'وايل', 'wael', 'wail'] },
  { canonical: 'hesham', arabic: 'هشام', variants: ['هشام', 'hesham', 'hisham'] },
  { canonical: 'sherif', arabic: 'شريف', variants: ['شريف', 'sherif', 'sharif', 'shereef'] },
  { canonical: 'ashraf', arabic: 'اشرف', variants: ['اشرف', 'ashraf'] },
  { canonical: 'ayman', arabic: 'ايمن', variants: ['ايمن', 'ayman', 'aiman'] },
  { canonical: 'gamal', arabic: 'جمال', variants: ['جمال', 'gamal', 'jamal'] },
  { canonical: 'maged', arabic: 'ماجد', variants: ['ماجد', 'maged', 'majed', 'magid'] },
  { canonical: 'alaa', arabic: 'علاء', variants: ['علاء', 'alaa', 'ala'] },
  { canonical: 'yehia', arabic: 'يحيي', variants: ['يحيي', 'يحيى', 'yehia', 'yahia', 'yahya', 'yehya'] },
  { canonical: 'mazen', arabic: 'مازن', variants: ['مازن', 'mazen', 'mazin'] },
  { canonical: 'adam', arabic: 'ادم', variants: ['ادم', 'آدم', 'adam'] },
  { canonical: 'moaz', arabic: 'معاذ', variants: ['معاذ', 'moaz', 'moaaz', 'muaz'] },
  { canonical: 'anas', arabic: 'انس', variants: ['انس', 'anas'] },
  { canonical: 'belal', arabic: 'بلال', variants: ['بلال', 'belal', 'bilal'] },
  { canonical: 'mina', arabic: 'مينا', variants: ['مينا', 'mina', 'meena'] },
  { canonical: 'kirollos', arabic: 'كيرلس', variants: ['كيرلس', 'كييرلس', 'kirollos', 'kyrillos', 'kerolos', 'kirolos'] },
  { canonical: 'bishoy', arabic: 'بيشوي', variants: ['بيشوي', 'bishoy', 'beshoy', 'bishoi'] },
  { canonical: 'george', arabic: 'جورج', variants: ['جورج', 'george', 'gorge'] },
  { canonical: 'saeed', arabic: 'سعيد', variants: ['سعيد', 'saeed', 'said', 'saied'] },
  { canonical: 'saad', arabic: 'سعد', variants: ['سعد', 'saad', 'sa3d', 'sad'] },
  { canonical: 'essam', arabic: 'عصام', variants: ['عصام', 'essam', 'isam', 'esam'] },
  { canonical: 'emad', arabic: 'عماد', variants: ['عماد', 'emad', 'imad'] },
  { canonical: 'walid', arabic: 'وليد', variants: ['وليد', 'walid', 'waleed'] },
  { canonical: 'nabil', arabic: 'نبيل', variants: ['نبيل', 'nabil', 'nabeel'] },
  { canonical: 'samir', arabic: 'سمير', variants: ['سمير', 'samir', 'sameer'] },
  { canonical: 'ramadan', arabic: 'رمضان', variants: ['رمضان', 'ramadan'] },
  { canonical: 'salah', arabic: 'صلاح', variants: ['صلاح', 'salah'] },
  { canonical: 'shaaban', arabic: 'شعبان', variants: ['شعبان', 'shaaban', 'shaban'] },
  { canonical: 'magdy', arabic: 'مجدي', variants: ['مجدي', 'magdy', 'magdi', 'majdi'] },
  { canonical: 'fathy', arabic: 'فتحي', variants: ['فتحي', 'fathy', 'fathi'] },
  { canonical: 'ehab', arabic: 'ايهاب', variants: ['ايهاب', 'ehab', 'ihab'] },
  { canonical: 'adel', arabic: 'عادل', variants: ['عادل', 'adel', 'adil'] },
  { canonical: 'mansour', arabic: 'منصور', variants: ['منصور', 'mansour', 'mansor', 'mansur'] },
  { canonical: 'farouk', arabic: 'فاروق', variants: ['فاروق', 'farouk', 'farooq', 'farok'] },
  { canonical: 'osama', arabic: 'اسامه', variants: ['اسامه', 'اسامة', 'osama', 'usama', 'ossama'] },
  { canonical: 'hazem', arabic: 'حازم', variants: ['حازم', 'hazem', 'hazim'] },
  { canonical: 'hatem', arabic: 'حاتم', variants: ['حاتم', 'hatem', 'hatim'] },
  { canonical: 'rami', arabic: 'رامي', variants: ['رامي', 'rami', 'ramy'] },
  { canonical: 'shady', arabic: 'شادي', variants: ['شادي', 'shady', 'shadi'] },
  { canonical: 'fady', arabic: 'فادي', variants: ['فادي', 'fady', 'fadi'] },
  { canonical: 'tamer', arabic: 'تامر', variants: ['تامر', 'tamer', 'tamir'] },
  { canonical: 'medhat', arabic: 'مدحت', variants: ['مدحت', 'medhat', 'midhat'] },
  { canonical: 'raafat', arabic: 'رافت', variants: ['رافت', 'رأفت', 'raafat', 'rafat'] },
  { canonical: 'gamal_no', arabic: 'جميل', variants: ['جميل', 'gamil', 'jamil', 'gameel'] },
  { canonical: 'nasser', arabic: 'ناصر', variants: ['ناصر', 'nasser', 'naser', 'nasir'] },
  { canonical: 'ragab', arabic: 'رجب', variants: ['رجب', 'ragab', 'rajab'] },
  { canonical: 'saied_gaber', arabic: 'جابر', variants: ['جابر', 'gaber', 'jaber', 'jabir'] },
  { canonical: 'kamel', arabic: 'كامل', variants: ['كامل', 'kamel', 'kamil'] },
  { canonical: 'fouad', arabic: 'فؤاد', variants: ['فؤاد', 'فواد', 'fouad', 'fuad', 'foad'] },
  { canonical: 'mamdouh', arabic: 'ممدوح', variants: ['ممدوح', 'mamdouh', 'mamduh'] },
  { canonical: 'sobhy', arabic: 'صبحي', variants: ['صبحي', 'sobhy', 'sobhi', 'subhi'] },
  { canonical: 'awad', arabic: 'عوض', variants: ['عوض', 'awad'] },
  { canonical: 'badr', arabic: 'بدر', variants: ['بدر', 'badr'] },
  { canonical: 'galal', arabic: 'جلال', variants: ['جلال', 'galal', 'jalal'] },
  { canonical: 'hamza', arabic: 'حمزه', variants: ['حمزه', 'حمزة', 'hamza'] },
  { canonical: 'khalifa', arabic: 'خليفه', variants: ['خليفه', 'خليفة', 'khalifa'] },
  { canonical: 'shehata', arabic: 'شحاته', variants: ['شحاته', 'شحاتة', 'shehata', 'shahata'] },
  { canonical: 'atwa', arabic: 'عطوه', variants: ['عطوه', 'عطوة', 'atwa'] },
  { canonical: 'zaki', arabic: 'زكي', variants: ['زكي', 'zaki', 'zaky'] },
  { canonical: 'helmy', arabic: 'حلمي', variants: ['حلمي', 'helmy', 'helmi', 'hilmy'] },
  { canonical: 'sayed_no', arabic: 'السيد', variants: ['السيد', 'سيد', 'elsayed', 'alsayed', 'elsayd', 'sayed', 'alsaid'] },
  { canonical: 'elsayed', arabic: 'السيد', variants: ['السيد', 'سيد', 'elsayed', 'alsayed', 'elsayd', 'sayed'] },
  { canonical: 'hamed', arabic: 'حامد', variants: ['حامد', 'hamed', 'hamid'] },
  { canonical: 'khedr', arabic: 'خضر', variants: ['خضر', 'khedr', 'khidr', 'kheder'] },
  { canonical: 'khallaf', arabic: 'خلاف', variants: ['خلاف', 'khallaf', 'khalaf'] },
  { canonical: 'neda', arabic: 'ندا', variants: ['ندا', 'ندى', 'neda', 'nada'] },
  { canonical: 'soliman', arabic: 'سليمان', variants: ['سليمان', 'soliman', 'suleiman', 'suliman', 'sleman'] },
  { canonical: 'shawky', arabic: 'شوقي', variants: ['شوقي', 'shawky', 'shawki'] },
  { canonical: 'labib', arabic: 'لبيب', variants: ['لبيب', 'labib', 'labeeb'] },
  { canonical: 'lotfy', arabic: 'لطفي', variants: ['لطفي', 'lotfy', 'lotfi', 'lutfi'] },
  { canonical: 'mokhtar', arabic: 'مختار', variants: ['مختار', 'mokhtar', 'mukhtar'] },
  { canonical: 'nassar', arabic: 'نصار', variants: ['نصار', 'nassar', 'nasar'] },
  { canonical: 'qasem', arabic: 'قاسم', variants: ['قاسم', 'qasem', 'kasem', 'qasim'] },
  { canonical: 'radwan', arabic: 'رضوان', variants: ['رضوان', 'radwan', 'redwan'] },
  { canonical: 'saqr', arabic: 'صقر', variants: ['صقر', 'saqr', 'sakr'] },
  { canonical: 'taha', arabic: 'طه', variants: ['طه', 'taha'] },
  { canonical: 'younes', arabic: 'يونس', variants: ['يونس', 'younes', 'younis', 'yunis'] },
  { canonical: 'zakaria', arabic: 'زكريا', variants: ['زكريا', 'zakaria', 'zakarya'] },
  { canonical: 'eyad', arabic: 'اياد', variants: ['اياد', 'eyad', 'iyad'] },
  { canonical: 'marwan', arabic: 'مروان', variants: ['مروان', 'marwan'] },
  { canonical: 'adham', arabic: 'ادهم', variants: ['ادهم', 'adham'] },
  { canonical: 'mazhar', arabic: 'مظهر', variants: ['مظهر', 'mazhar'] },
  { canonical: 'safwat', arabic: 'صفوت', variants: ['صفوت', 'safwat'] },
  { canonical: 'refaat', arabic: 'رفعت', variants: ['رفعت', 'refaat', 'rifaat', 'refat'] },
  { canonical: 'sabry', arabic: 'صبري', variants: ['صبري', 'sabry', 'sabri'] },
  { canonical: 'gamaly', arabic: 'الجمال', variants: ['الجمال', 'elgamal', 'algamal'] },
  { canonical: 'shabrawy', arabic: 'الشبراوي', variants: ['الشبراوي', 'elshabrawy', 'shabrawy'] },
  { canonical: 'sadek', arabic: 'صادق', variants: ['صادق', 'sadek', 'sadiq'] },
  { canonical: 'badawy', arabic: 'بدوي', variants: ['بدوي', 'badawy', 'badawi'] },

  // Female given names
  { canonical: 'nour', arabic: 'نور', variants: ['نور', 'nour', 'nor', 'noor'] },
  { canonical: 'nourhan', arabic: 'نورهان', variants: ['نورهان', 'nourhan', 'norhan', 'noorhan'] },
  { canonical: 'nermen', arabic: 'نرمين', variants: ['نرمين', 'نيرمين', 'نرمي', 'nermen', 'nermeen', 'narmin', 'nermin', 'nirmeen'] },
  { canonical: 'hanaa', arabic: 'هناء', variants: ['هناء', 'هنا', 'hanaa', 'hana'] },
  { canonical: 'basmala', arabic: 'بسمله', variants: ['بسمله', 'بسملة', 'basmala', 'basmalla', 'basmla'] },
  { canonical: 'salma', arabic: 'سلمي', variants: ['سلمي', 'سلمى', 'salma'] },
  { canonical: 'habiba', arabic: 'حبيبه', variants: ['حبيبه', 'حبيبة', 'habiba', 'habeeba'] },
  { canonical: 'mariam', arabic: 'مريم', variants: ['مريم', 'mariam', 'maryam', 'meriam'] },
  { canonical: 'rawan', arabic: 'روان', variants: ['روان', 'rawan'] },
  { canonical: 'rana', arabic: 'رنا', variants: ['رنا', 'rana'] },
  { canonical: 'ganna', arabic: 'جنه', variants: ['جنه', 'جنة', 'ganna', 'jana', 'janna', 'gana'] },
  { canonical: 'marwa', arabic: 'مروه', variants: ['مروه', 'مروة', 'marwa'] },
  { canonical: 'yasmine', arabic: 'ياسمين', variants: ['ياسمين', 'yasmine', 'yasmin', 'yasmeen'] },
  { canonical: 'tasneem', arabic: 'تسنيم', variants: ['تسنيم', 'tasneem', 'tasnim'] },
  { canonical: 'omnia', arabic: 'امنيه', variants: ['امنيه', 'أمنية', 'امنية', 'omnia', 'umnia', 'omneya'] },
  { canonical: 'sara', arabic: 'ساره', variants: ['ساره', 'سارة', 'sara', 'sarah'] },
  { canonical: 'aya', arabic: 'ايه', variants: ['ايه', 'آية', 'اية', 'aya', 'ayah'] },
  { canonical: 'dina', arabic: 'دينا', variants: ['دينا', 'dina', 'deena'] },
  { canonical: 'shahd', arabic: 'شهد', variants: ['شهد', 'shahd', 'shhd'] },
  { canonical: 'mayar', arabic: 'ميار', variants: ['ميار', 'mayar', 'maiar'] },
  { canonical: 'shorouk', arabic: 'شروق', variants: ['شروق', 'shorouk', 'shrouk', 'shorok', 'shuruq'] },
  { canonical: 'sohaila', arabic: 'سهيله', variants: ['سهيله', 'سهيلة', 'sohaila', 'suhaila', 'sohila', 'sohayla'] },
  { canonical: 'menna', arabic: 'منه', variants: ['منه', 'منة', 'menna', 'mena', 'mennah'] },
  { canonical: 'fatma', arabic: 'فاطمه', variants: ['فاطمه', 'فاطمة', 'fatma', 'fatima', 'fatema'] },
  { canonical: 'hagar', arabic: 'هاجر', variants: ['هاجر', 'hagar', 'hajar', 'hager'] },
  { canonical: 'doaa', arabic: 'دعاء', variants: ['دعاء', 'doaa', 'dua', 'duaa'] },
  { canonical: 'esraa', arabic: 'اسراء', variants: ['اسراء', 'إسراء', 'esraa', 'israa', 'esra', 'isra'] },
  { canonical: 'asmaa', arabic: 'اسماء', variants: ['اسماء', 'أسماء', 'asmaa', 'asma'] },
  { canonical: 'shaimaa', arabic: 'شيماء', variants: ['شيماء', 'shaimaa', 'shaymaa', 'shimaa', 'shayma'] },
  { canonical: 'rahma', arabic: 'رحمه', variants: ['رحمه', 'رحمة', 'rahma', 'ra7ma'] },
  { canonical: 'malak', arabic: 'ملك', variants: ['ملك', 'malak', 'malik'] },
  { canonical: 'farah', arabic: 'فرح', variants: ['فرح', 'farah', 'fara7'] },
  { canonical: 'hoda', arabic: 'هدي', variants: ['هدي', 'هدى', 'hoda', 'huda'] },
  { canonical: 'noha', arabic: 'نهي', variants: ['نهي', 'نهى', 'noha', 'nuha'] },
  { canonical: 'mona', arabic: 'مني', variants: ['مني', 'منى', 'mona', 'muna'] },
  { canonical: 'eman', arabic: 'ايمان', variants: ['ايمان', 'إيمان', 'eman', 'iman', 'eiman'] },
  { canonical: 'marina', arabic: 'مارينا', variants: ['مارينا', 'marina', 'mareena'] },
  { canonical: 'reem', arabic: 'ريم', variants: ['ريم', 'reem', 'rim'] },
  { canonical: 'reham', arabic: 'ريهام', variants: ['ريهام', 'reham', 'riham'] },
  { canonical: 'laila', arabic: 'ليلي', variants: ['ليلي', 'ليلى', 'laila', 'layla', 'leila'] },
  { canonical: 'yara', arabic: 'يارا', variants: ['يارا', 'yara'] },
  { canonical: 'mai', arabic: 'مي', variants: ['مي', 'mai', 'may'] },
  { canonical: 'heba', arabic: 'هبه', variants: ['هبه', 'هبة', 'heba', 'hiba'] },
  { canonical: 'rola', arabic: 'رولا', variants: ['رولا', 'rola', 'rula'] },
  { canonical: 'naglaa', arabic: 'نجلاء', variants: ['نجلاء', 'naglaa', 'nagla'] },
  { canonical: 'alaa_f', arabic: 'الاء', variants: ['الاء', 'آلاء', 'alaa_f'] },
  { canonical: 'farida', arabic: 'فريده', variants: ['فريده', 'فريدة', 'farida', 'fareeda'] },
  { canonical: 'jana_alt', arabic: 'جني', variants: ['جني', 'جنى', 'ganna'] },
  { canonical: 'hala', arabic: 'هاله', variants: ['هاله', 'هالة', 'hala'] },
  { canonical: 'arwa', arabic: 'اروي', variants: ['اروي', 'أروى', 'arwa'] },
  { canonical: 'lamis', arabic: 'لميس', variants: ['لميس', 'lamis', 'lamees'] },
  { canonical: 'roaa', arabic: 'رؤي', variants: ['رؤي', 'رؤى', 'roaa', 'roa'] },
  { canonical: 'ghada', arabic: 'غاده', variants: ['غاده', 'غادة', 'ghada'] },
  { canonical: 'samira', arabic: 'سميره', variants: ['سميره', 'سميرة', 'samira', 'sameera'] },
  { canonical: 'amira', arabic: 'اميره', variants: ['اميره', 'أميرة', 'amira', 'ameera'] },
  { canonical: 'donia', arabic: 'دنيا', variants: ['دنيا', 'donia', 'dunya', 'donya'] },
  { canonical: 'yasmina', arabic: 'ياسمينا', variants: ['ياسمينا', 'yasmina'] },
  { canonical: 'sondos', arabic: 'سندس', variants: ['سندس', 'sondos', 'sondus', 'sundus'] },
  { canonical: 'toka', arabic: 'تقي', variants: ['تقي', 'تقى', 'toka', 'toqa', 'taqa'] },
  { canonical: 'rowaida', arabic: 'رويدا', variants: ['رويدا', 'rowaida', 'ruwaida', 'rowad'] },
  { canonical: 'nesma', arabic: 'نسمه', variants: ['نسمه', 'نسمة', 'nesma', 'nasma'] },
  { canonical: 'noura', arabic: 'نورا', variants: ['نورا', 'noura', 'nora'] },
  { canonical: 'mira', arabic: 'ميرا', variants: ['ميرا', 'mira'] },
  { canonical: 'verena', arabic: 'فيرينا', variants: ['فيرينا', 'verena', 'verina'] },
  { canonical: 'demiana', arabic: 'دميانه', variants: ['دميانه', 'دميانة', 'demiana', 'damiana'] },
  { canonical: 'clara', arabic: 'كلارا', variants: ['كلارا', 'clara'] },
];

const canonicalMap: Record<string, string> = {};
const arabicMap: Record<string, string> = {};

// Avoid mapping ambiguous Franco shorthand '3mr' (could be عمرو or عمر) blindly to one canonical form
const AMBIGUOUS_VARIANTS = new Set(['3mr', 'hosny_no', 'alaa_f']);

for (const entry of LEXICON_ENTRIES) {
  // Normalize sentinel canonical names used only to register extra Arabic rows cleanly
  const effectiveCanonical =
    entry.canonical === 'gamal_no'
      ? 'gamil'
      : entry.canonical === 'saied_gaber'
        ? 'gaber'
        : entry.canonical === 'sayed_no'
          ? 'elsayed'
          : entry.canonical === 'alaa_f'
            ? 'alaa'
            : entry.canonical === 'jana_alt'
              ? 'ganna'
              : entry.canonical;

  if (!arabicMap[effectiveCanonical]) {
    arabicMap[effectiveCanonical] = entry.arabic;
  }

  for (const variant of entry.variants) {
    if (AMBIGUOUS_VARIANTS.has(variant)) continue;
    const key = variant.toLowerCase();
    if (!canonicalMap[key]) {
      canonicalMap[key] = effectiveCanonical;
    }
  }
}

export const EGYPTIAN_NAME_CANONICAL_MAP: Readonly<Record<string, string>> = canonicalMap;
export const CANONICAL_TO_ARABIC_MAP: Readonly<Record<string, string>> = arabicMap;
