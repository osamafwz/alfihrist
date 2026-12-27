#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""تصنيف سجلات الفهرست على ISCED-F 2013 (الأسماء والأكواد الرسمية العربية).
قاعدة صارمة: التصنيف من حقول البيانات الصريحة فقط (موضوع/قسم/مجلة)، وأي سجل
لا يحتوي دليلًا صريحًا يبقى «غير مصنّف». لا تخمين من العنوان.
"""
import gzip, json, glob, os, re, sys, shutil
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ---------- التصنيف الرسمي (كما في الملف العربي الرسمي) ----------
BROAD = {
    '00': 'البرامج والمؤهلات العامة',
    '01': 'التعليم',
    '02': 'الفنون والعلوم الإنسانية',
    '03': 'العلوم الاجتماعية والصحافة والمعلومات',
    '04': 'الأعمال والإدارة والقانون',
    '05': 'العلوم الطبيعية والرياضيات والإحصاء',
    '06': 'تقنيات المعلومات والاتصالات',
    '07': 'الهندسة والتصنيع والبناء',
    '08': 'الزراعة والغابات ومصايد الأسماك والبيطرة',
    '09': 'الصحة والرعاية',
    '10': 'الخدمات',
}
NARROW = {
    '001': 'البرامج والمؤهلات الأساسية', '002': 'محو الأمية والحساب', '003': 'المهارات الشخصية والتنمية',
    '011': 'التعليم',
    '021': 'الفنون', '022': 'العلوم الإنسانية عدا اللغات', '023': 'اللغات',
    '031': 'العلوم الاجتماعية والسلوكية', '032': 'الصحافة والمعلومات',
    '041': 'الأعمال والإدارة', '042': 'القانون',
    '051': 'العلوم البيولوجية والمتصلة بها', '052': 'البيئة', '053': 'العلوم الفيزيائية',
    '054': 'الرياضيات والإحصاء',
    '061': 'تقنيات المعلومات والاتصالات',
    '071': 'الهندسة والحرف الهندسية', '072': 'التصنيع والمعالجة', '073': 'العمارة والبناء',
    '081': 'الزراعة', '082': 'الغابات', '083': 'مصايد الأسماك', '084': 'البيطرة',
    '091': 'الصحة', '092': 'الرعاية',
    '101': 'الخدمات الشخصية', '102': 'خدمات النظافة والصحة المهنية', '103': 'خدمات الأمن',
    '104': 'خدمات النقل',
}
DETAIL = {
    '0011': 'البرامج والمؤهلات الأساسية', '0021': 'محو الأمية والحساب', '0031': 'المهارات الشخصية والتنمية',
    '0111': 'علوم التربية', '0112': 'إعداد معلمي مرحلة ما قبل المدرسة',
    '0113': 'إعداد المعلمين دون تخصص موضوعي', '0114': 'إعداد المعلمين مع تخصص موضوعي',
    '0211': 'التقنيات السمعية البصرية والإنتاج الإعلامي',
    '0212': 'تصميم الأزياء والتصميم الداخلي والصناعي', '0213': 'الفنون الجميلة',
    '0214': 'الحرف اليدوية', '0215': 'الموسيقى والفنون الأدائية',
    '0221': 'الدين واللاهوت', '0222': 'التاريخ والآثار', '0223': 'الفلسفة والأخلاق',
    '0231': 'اكتساب اللغة', '0232': 'الأدب واللسانيات',
    '0311': 'الاقتصاد', '0312': 'العلوم السياسية والتربية المدنية', '0313': 'علم النفس',
    '0314': 'علم الاجتماع والدراسات الثقافية',
    '0321': 'الصحافة وإعداد التقارير', '0322': 'دراسات المكتبات والمعلومات والأرشيف',
    '0411': 'المحاسبة والضرائب', '0412': 'المالية والمصارف والتأمين', '0413': 'الإدارة والتنظيم',
    '0414': 'التسويق والإعلان', '0415': 'أعمال السكرتارية والمكاتب',
    '0416': 'البيع بالجملة والتجزئة', '0417': 'مهارات العمل',
    '0421': 'القانون',
    '0511': 'علم الأحياء', '0512': 'الكيمياء الحيوية',
    '0521': 'العلوم البيئية', '0522': 'البيئات الطبيعية والحياة البرية',
    '0531': 'الكيمياء', '0532': 'علوم الأرض', '0533': 'الفيزياء',
    '0541': 'الرياضيات', '0542': 'الإحصاء',
    '0611': 'استخدام الحاسوب', '0612': 'تصميم وإدارة قواعد البيانات والشبكات',
    '0613': 'تطوير وتحليل البرمجيات والتطبيقات',
    '0711': 'الهندسة الكيميائية والعمليات', '0712': 'تقنية حماية البيئة',
    '0713': 'الكهرباء والطاقة', '0714': 'الإلكترونيات والأتمتة',
    '0715': 'الميكانيكا وأعمال المعادن', '0716': 'المركبات والسفن والطائرات',
    '0721': 'معالجة الأغذية', '0722': 'المواد', '0723': 'المنسوجات', '0724': 'التعدين والاستخراج',
    '0731': 'العمارة وتخطيط المدن', '0732': 'البناء والهندسة المدنية',
    '0811': 'إنتاج المحاصيل والثروة الحيوانية', '0812': 'البستنة',
    '0821': 'الغابات', '0831': 'مصايد الأسماك', '0841': 'البيطرة',
    '0911': 'دراسات طب الأسنان', '0912': 'الطب', '0913': 'التمريض والقبالة',
    '0914': 'تقنية التشخيص والعلاج الطبي', '0915': 'العلاج والتأهيل', '0916': 'الصيدلة',
    '0917': 'الطب التقليدي والتكميلي والعلاج',
    '0921': 'رعاية المسنين والبالغين ذوي الإعاقة', '0922': 'رعاية الأطفال وخدمات الشباب',
    '0923': 'العمل الاجتماعي والإرشاد',
    '1011': 'الخدمات المنزلية', '1012': 'خدمات الشعر والتجميل',
    '1013': 'الفنادق والمطاعم والتموين', '1014': 'الرياضة', '1015': 'السفر والسياحة والترفيه',
    '1021': 'الإصحاح المجتمعي', '1022': 'الصحة والسلامة المهنية',
    '1031': 'الشؤون العسكرية والدفاع', '1032': 'حماية الأشخاص والممتلكات',
    '1041': 'خدمات النقل',
}

# ---------- قواعد الكلمات: (كود تفصيلي، كلمات عربية/إنجليزية) ----------
# تُطابَق على الحقول الصريحة فقط (موضوع/قسم/مجلة)، بحدود كلمة، وبدون تشكيل.
RULES = [
    ('0111', ['علوم التربية', 'أصول التربية', 'المناهج', 'طرق التدريس', 'التربية المقارنة', 'تعليم', 'education', 'curriculum', 'pedagogy', 'teaching']),
    ('0114', ['إعداد المعلمين', 'إعداد المعلم', 'teacher education', 'teacher training']),
    ('0211', ['الإنتاج الإعلامي', 'السمعي البصري', 'media production', 'audiovisual']),
    ('0212', ['تصميم الأزياء', 'التصميم الداخلي', 'التصميم الصناعي', 'fashion design', 'interior design', 'industrial design']),
    ('0213', ['الفنون الجميلة', 'fine arts', 'plastic arts']),
    ('0214', ['الحرف اليدوية', 'handicraft', 'crafts']),
    ('0215', ['الموسيقى', 'الفنون الأدائية', 'music', 'performing arts']),
    ('0221', ['الشريعة', 'الفقه', 'أصول الدين', 'الدراسات الإسلامية', 'الحديث', 'التفسير', 'العقيدة', 'اللاهوت', 'islamic studies', 'islamic law', 'theology', 'religion', 'quran', 'hadith', 'fiqh']),
    ('0222', ['التاريخ', 'الآثار', 'history', 'archaeology', 'antiquities']),
    ('0223', ['الفلسفة', 'الأخلاق', 'philosophy', 'ethics']),
    ('0231', ['اكتساب اللغة', 'language acquisition']),
    ('0232', ['الأدب', 'اللغة العربية', 'اللسانيات', 'النقد الأدبي', 'الأدب الإنجليزي', 'literature', 'linguistics', 'literary', 'language and literature', 'english language', 'poetry', 'الشعر', 'الرواية', 'novel', 'النحو', 'grammar', 'البلاغة', 'rhetoric', 'النثر']),
    ('0311', ['الاقتصاد', 'economics', 'economy']),
    ('0312', ['العلوم السياسية', 'السياسة', 'political science', 'politics', 'international relations', 'العلاقات الدولية']),
    ('0313', ['علم النفس', 'psychology', 'psychological']),
    ('0314', ['علم الاجتماع', 'الدراسات الثقافية', 'sociology', 'social studies', 'cultural studies', 'anthropology', 'الأنثروبولوجيا']),
    ('0321', ['الصحافة', 'الإعلام', 'journalism', 'media studies', 'mass communication', 'communication']),
    ('0322', ['المكتبات', 'المعلومات والأرشيف', 'library science', 'information science', 'archival']),
    ('0411', ['المحاسبة', 'الضرائب', 'accounting', 'taxation', 'auditing', 'المراجعة']),
    ('0412', ['المالية', 'المصارف', 'التأمين', 'finance', 'banking', 'insurance']),
    ('0413', ['إدارة الأعمال', 'الإدارة', 'business administration', 'management', 'organizational']),
    ('0414', ['التسويق', 'الإعلان', 'marketing', 'advertising']),
    ('0415', ['السكرتارية', 'secretarial']),
    ('0416', ['البيع بالتجزئة', 'retail', 'wholesale']),
    ('0417', ['مهارات العمل', 'employability']),
    ('0421', ['القانون', 'الشريعة والقانون', 'law', 'legal', 'jurisprudence', 'legislation', 'التشريع']),
    ('0511', ['علم الأحياء', 'الأحياء', 'البيولوجيا', 'biology', 'biological', 'botany', 'zoology', 'microbiology', 'entomology', 'genetics', 'الحشرات', 'النبات', 'الحيوان']),
    ('0512', ['الكيمياء الحيوية', 'biochemistry']),
    ('0521', ['العلوم البيئية', 'البيئة', 'environmental', 'ecology']),
    ('0522', ['الحياة البرية', 'wildlife', 'conservation']),
    ('0531', ['الكيمياء', 'chemistry', 'chemical']),
    ('0532', ['علوم الأرض', 'الجيولوجيا', 'earth science', 'geology', 'geophysics', 'geography', 'الجغرافيا']),
    ('0533', ['الفيزياء', 'physics', 'physical']),
    ('0541', ['الرياضيات', 'mathematics', 'mathematical', 'algebra', 'calculus', 'geometry']),
    ('0542', ['الإحصاء', 'statistics', 'statistical']),
    ('0611', ['استخدام الحاسوب', 'computer literacy', 'icdl']),
    ('0612', ['قواعد البيانات', 'الشبكات', 'database', 'networks', 'networking', 'information systems', 'نظم المعلومات']),
    ('0613', ['علوم الحاسوب', 'هندسة البرمجيات', 'computer science', 'software', 'informatics', 'artificial intelligence', 'الذكاء الاصطناعي', 'machine learning', 'data science', 'cybersecurity', 'أمن المعلومات']),
    ('0711', ['الهندسة الكيميائية', 'chemical engineering']),
    ('0712', ['حماية البيئة', 'environmental engineering', 'الهندسة البيئية']),
    ('0713', ['الهندسة الكهربائية', 'electrical engineering', 'power engineering', 'هندسة الطاقة', 'electric']),
    ('0714', ['الإلكترونيات', 'electronics', 'automation', 'mechatronics', 'الميكاترونكس', 'control engineering']),
    ('0715', ['الهندسة الميكانيكية', 'mechanical engineering', 'metallurgy', 'المعادن']),
    ('0716', ['هندسة السيارات', 'automotive', 'aerospace', 'الطيران', 'marine engineering', 'هندسة السفن']),
    ('0721', ['معالجة الأغذية', 'food processing', 'food science', 'علوم الأغذية', 'التصنيع الغذائي']),
    ('0722', ['علوم المواد', 'materials science', 'materials engineering', 'هندسة المواد']),
    ('0723', ['المنسوجات', 'textiles', 'textile']),
    ('0724', ['التعدين', 'mining', 'extraction']),
    ('0731', ['العمارة', 'التخطيط العمراني', 'architecture', 'urban planning', 'التصميم العمراني']),
    ('0732', ['الهندسة المدنية', 'civil engineering', 'construction', 'الإنشاءات', 'structural engineering', 'الهندسة الإنشائية', 'surveying', 'المساحة']),
    ('0811', ['الزراعة', 'الإنتاج الحيواني', 'المحاصيل', 'agriculture', 'agronomy', 'crop', 'animal production', 'soil', 'التربة']),
    ('0812', ['البستنة', 'horticulture']),
    ('0821', ['الغابات', 'forestry']),
    ('0831', ['مصايد الأسماك', 'fisheries', 'aquaculture', 'الاستزراع السمكي']),
    ('0841', ['البيطرة', 'veterinary', 'الطب البيطري']),
    ('0911', ['طب الأسنان', 'dentistry', 'dental']),
    ('0912', ['الطب', 'medicine', 'medical', 'surgery', 'الجراحة', 'cardiology', 'oncology', 'pediatrics', 'pathology', 'radiology', 'anatomy', 'التشريح', 'physiology', 'علم وظائف الأعضاء', 'public health', 'الصحة العامة', 'epidemiology', 'الأوبئة']),
    ('0913', ['التمريض', 'القبالة', 'nursing', 'midwifery']),
    ('0914', ['تقنية التشخيص', 'medical technology', 'medical laboratory', 'المختبرات الطبية', 'radiography', 'الأشعة']),
    ('0915', ['العلاج الطبيعي', 'physiotherapy', 'physical therapy', 'rehabilitation', 'التأهيل']),
    ('0916', ['الصيدلة', 'pharmacy', 'pharmaceutical', 'صيدلانية']),
    ('0917', ['الطب التقليدي', 'العلاج التكميلي', 'traditional medicine', 'complementary medicine']),
    ('0921', ['رعاية المسنين', 'elderly care', 'disability']),
    ('0922', ['رعاية الأطفال', 'child care', 'early childhood', 'الطفولة']),
    ('0923', ['العمل الاجتماعي', 'الإرشاد', 'social work', 'counseling', 'guidance']),
    ('1011', ['الخدمات المنزلية', 'home economics', 'الاقتصاد المنزلي']),
    ('1012', ['التجميل', 'cosmetology', 'beauty']),
    ('1013', ['الفنادق', 'المطاعم', 'hotel', 'hospitality', 'tourism and hotels']),
    ('1014', ['التربية الرياضية', 'الرياضة', 'physical education', 'sport', 'sports science', 'علوم الرياضة']),
    ('1015', ['السياحة', 'tourism', 'travel']),
    ('1021', ['الإصحاح', 'sanitation', 'community health']),
    ('1022', ['الصحة والسلامة المهنية', 'occupational health', 'occupational safety']),
    ('1031', ['الشؤون العسكرية', 'الدفاع', 'military science', 'defense studies']),
    ('1032', ['حماية الأشخاص', 'security studies', 'policing']),
    ('1041', ['خدمات النقل', 'النقل البحري', 'النقل الجوي', 'السكك الحديدية', 'حركة المرور', 'شبكة الطرق', 'الميناء البحري']),
]

# خريطة موضوعات الموقع الحالية → كود ISCED (للاستخدام كدليل عند غياب حقل أدق)
TOPIC_TO_CODE = {
    'medicine': '091', 'education': '011', 'business': '041', 'law': '042',
    'engineering': '071', 'social': '031', 'literature': '023', 'psychology': '0313',
    'sharia': '022', 'science': '05', 'computing': '061', 'arts': '021',
    'agriculture': '081', 'sport': '1014', 'other': '',
}

def norm(s):
    s = str(s or '')
    s = re.sub(r'[\u064B-\u0652\u0670\u0640]', '', s)  # تشكيل وتطويل
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ى', 'ي').replace('ة', 'ه')
    return re.sub(r'\s+', ' ', s).strip().lower()

RULES_N = [(code, [norm(k) for k in kws]) for code, kws in RULES]

# كلمات عامة ممنوعة كدليل من العنوان (تسبب تصنيفات غلط مثل «networks» في مقالة شبكات حاسوب)
GENERIC = set(norm(w) for w in [
    'networks', 'network', 'management', 'design', 'systems', 'system', 'media', 'information',
    'communication', 'power', 'energy', 'materials', 'material', 'control', 'data', 'analysis',
    'technology', 'studies', 'science', 'research', 'health', 'water', 'soil', 'plant', 'animal',
    'law', 'legal', 'finance', 'banking', 'insurance', 'marketing', 'city', 'urban', 'transport',
    'tourism', 'sport', 'sports', 'arts', 'art', 'history', 'language', 'literature', 'music',
    'religion', 'education', 'medicine', 'medical', 'pharmacy', 'nursing', 'surgery', 'dental',
    'chemical', 'biological', 'statistics', 'statistical', 'economic', 'economics', 'social',
    'political', 'culture', 'cultural', 'environmental', 'ecology', 'architecture', 'construction',
    'mining', 'textile', 'forestry', 'veterinary', 'agriculture', 'agronomy', 'crop', 'fisheries',
    'aquaculture', 'school', 'teaching', 'learning', 'students', 'student', 'teachers', 'teacher',
    'university', 'business', 'administration', 'software', 'database', 'electronics', 'automation',
    'mechanical', 'electrical', 'civil', 'structural', 'surveying', 'industrial', 'interior', 'fine',
    'crafts', 'journalism', 'library', 'psychology', 'philosophy', 'theology', 'geography', 'geology',
    'physics', 'mathematics', 'chemistry', 'biology', 'genetics', 'botany', 'zoology', 'conservation',
    'wildlife', 'sanitation', 'logistics', 'travel', 'hotel', 'beauty', 'disability', 'guidance',
    'counseling', 'rehabilitation', 'dentistry', 'oncology', 'cardiology', 'pathology', 'radiology',
    'anatomy', 'physiology', 'epidemiology', 'military', 'security', 'jurisprudence', 'legislation',
    'engineering', 'accounting', 'auditing', 'taxation', 'informatics', 'history',
    'العامه', 'البيئة', 'الطاقة', 'الادارة', 'الادب', 'التاريخ', 'الفنون', 'الرياضة', 'السياحة',
    'الصحة', 'التعليم', 'الزراعة', 'القانون', 'الاقتصاد', 'المجتمع', 'العلوم', 'التقنية',
])

# كلمات مقبولة من العنوان حتى لو مفردة (مصطلحات محددة لا تلتبس)
TITLE_OK = set(norm(w) for w in [
    'علم النفس', 'العلوم السياسية', 'علم الاجتماع', 'العلوم البيئية', 'الكيمياء الحيوية',
    'الذكاء الاصطناعي', 'علوم الحاسوب', 'هندسة البرمجيات', 'أمن المعلومات', 'التعلم الآلي',
    'الهندسة المدنية', 'الهندسة الكهربائية', 'الهندسة الميكانيكية', 'الهندسة الكيميائية',
    'الهندسة المعمارية', 'إدارة الأعمال', 'الطب البيطري', 'العلاج الطبيعي', 'الطب البشري',
    'طب الأسنان', 'التمريض', 'الصيدلة', 'المحاسبة', 'التسويق', 'الصحافة', 'المكتبات',
    'الشريعة', 'الفقه', 'التفسير', 'الحديث', 'اللاهوت', 'الفلسفة', 'الآثار', 'الجيولوجيا',
    'الفيزياء', 'الكيمياء', 'الرياضيات', 'الإحصاء', 'الأحياء', 'الفلك', 'الجغرافيا',
    'computer science', 'public health', 'machine learning', 'artificial intelligence',
    'data science', 'software engineering', 'electrical engineering', 'mechanical engineering',
    'civil engineering', 'chemical engineering', 'environmental engineering', 'materials science',
    'food science', 'veterinary medicine', 'physical therapy', 'occupational therapy',
    'business administration', 'political science', 'social work', 'library science',
    'information systems', 'cyber security', 'cybersecurity', 'clinical psychology',
    'organic chemistry', 'molecular biology', 'marine biology', 'soil science', 'plant pathology',
    'crop science', 'animal production', 'urban planning', 'interior design', 'fine arts',
    'performing arts', 'islamic studies', 'islamic law', 'quran', 'hadith', 'fiqh',
])

# ---------- كلمات المرساة: الكلمة الملتبسة ما تصنّفش لوحدها ----------
# المرساة = كلمة صريحة من نفس المجال. لو العنوان فيه كلمة ملتبسة بدون مرساة → غير مصنّف.
ANCHORS = {
    '1041': ['بحري','ميناء','مواني','سكة حديد','سككي','قطار','ترامواي','طيران','جوي','مطار',
             'خطوط جوية','بري','طريق','طرق سريعة','مركبة','مرور','حافلة','أتوبيس','شحن',
             'لوجستي','لوجستية','نقل حضري','نقل عام','نقل جماعي','نقل متعدد الوسائط','أسطول',
             'مرفأ','maritime','port','rail','railway','tramway','aviation','airline','airport',
             'freight','logistics','highway','traffic','vehicle','bus','fleet','multimodal'],
    '1031': ['شرطة','جيش','عسكري','حماية مدنية','إرهاب','دفاع مدني','قوات مسلحة','أمن قومي',
             'حرب','معركة','استراتيجية عسكرية','police','military','army','terrorism','defence forces'],
    '1015': ['سياحي','رحلات','وكالة سفر','مقصد سياحي','tourism','travel agency'],
    '1013': ['ضيافة','تموين','hospitality','hotel management'],
    '1014': ['رياضي','رياضة','ملاعب','أولمبي','تدريب بدني','sport','athletic','coach'],
    '1012': ['تجميل','beauty','cosmetology'],
    '0921': ['مسنين','إعاقة','ذوي الاحتياجات','elderly','disability'],
    '0922': ['أطفال','طفولة','حضانة','child','early childhood'],
    '0923': ['اجتماعي','إرشاد','خدمة اجتماعية','social work','counseling'],
    '1021': ['إصحاح','صرف صحي','نظافة','مياه الشرب','sanitation','sewage'],
    '1022': ['سلامة مهنية','صحة مهنية','حوادث العمل','occupational'],
    '1032': ['أمن','حراسة','شرطة','حماية','أمن معلومات','security','policing'],
    '1011': ['اقتصاد منزلي','home economics'],
    '0416': ['retail','wholesale'],
    '0417': ['سوق العمل','employability'],
    '0415': ['سكرتارية','مكاتب','إدارة مكتب','secretarial'],
    '0716': ['سيارات','مركبات','سفن','طائرات','automotive','aerospace','marine engineering'],
    '0723': ['منسوجات','ألياف نسيجية','textile'],
    '0724': ['تعدين','مناجم','استخراج','mining'],
    '0722': ['بوليمرات','سبائك','خواص المواد','materials science'],
    '0721': ['تصنيع غذائي','علوم الأغذية','food technology'],
    '0821': ['غابات','حراجة','forestry'],
    '0831': ['أسماك','مصايد','استزراع سمكي','fisheries'],
    '0841': ['بيطري','حيوان','vet','veterinary'],
    '0812': ['بستنة','horticulture'],
    '0214': ['crafts'],
    '0211': ['سمعي بصري','إنتاج إعلامي'],
    '0322': ['مكتبات','أرشيف','library','archival'],
    '0411': ['محاسبة','ضرائب','مراجعة','accounting','audit'],
    '0412': ['مالية','مصارف','تأمين','finance','banking','insurance'],
    '0413': ['إدارة أعمال','تنظيم','management'],
    '0414': ['تسويق','إعلان','marketing'],
    '0421': ['قانون','تشريع','قضائي','law','legal'],
    '0221': ['دين','لاهوت','شريعة','فقه','إسلامي','religion','theology','islamic'],
    '0222': ['تاريخ','آثار','حضارة','history','archaeology'],
    '0223': ['فلسفة','أخلاق','منطق','philosophy','ethics'],
    '0311': ['اقتصاد','economics'],
    '0312': ['سياسة','دولة','حكم','political'],
    '0313': ['نفس','سلوك','psychology'],
    '0314': ['مجتمع','اجتماع','أنثروبولوجيا','sociology'],
    '0321': ['صحافة','إعلام','اتصال','journalism','media'],
    '0111': ['تربية','تعليم','مناهج','تدريس','education'],
    '0114': ['إعداد المعلمين','teacher'],
    '0213': ['فنون جميلة','رسم','نحت','fine arts'],
    '0215': ['موسيقى','مسرح','فنون أدائية','music','performing arts'],
    '0212': ['أزياء','تصميم داخلي','تصميم صناعي','fashion','interior design'],
    '0232': ['أدب','لغة','لسانيات','نحو','بلاغة','literature','linguistics'],
    '0231': ['اكتساب اللغة','language acquisition'],
    '0511': ['أحياء','بيولوجيا','نبات','حيوان','biology'],
    '0512': ['كيمياء حيوية','biochemistry'],
    '0521': ['بيئة','علوم بيئية','environment'],
    '0522': ['حياة برية','wildlife'],
    '0531': ['كيمياء','chemistry'],
    '0532': ['جيولوجيا','أرض','جغرافيا','geology','geography'],
    '0533': ['فيزياء','physics'],
    '0541': ['رياضيات','mathematics'],
    '0542': ['إحصاء','statistics'],
    '0611': ['حاسوب','icdl','computer literacy'],
    '0612': ['شبكات','قواعد بيانات','نظم معلومات','database','networks'],
    '0613': ['برمجيات','حاسوب','ذكاء اصطناعي','software','computer science'],
    '0711': ['هندسة كيميائية','chemical engineering'],
    '0712': ['هندسة بيئية','حماية البيئة','environmental engineering'],
    '0713': ['كهرباء','هندسة كهربائية','طاقة','electrical'],
    '0714': ['إلكترونيات','أتمتة','ميكاترونكس','electronics','automation'],
    '0715': ['ميكانيكا','معادن','هندسة ميكانيكية','mechanical'],
    '0731': ['عمارة','تخطيط عمراني','architecture','urban'],
    '0732': ['هندسة مدنية','إنشاءات','بناء','civil engineering','construction'],
    '0811': ['زراعة','محاصيل','إنتاج حيواني','agriculture'],
    '0911': ['أسنان','dentistry'],
    '0912': ['طب','جراحة','مرض','medicine','surgery'],
    '0913': ['تمريض','قبالة','nursing'],
    '0914': ['تشخيص','مختبرات طبية','أشعة','radiology'],
    '0915': ['علاج طبيعي','تأهيل','physiotherapy'],
    '0916': ['صيدلة','دواء','pharmacy'],
    '0917': ['طب تقليدي','علاج تكميلي','traditional medicine'],
    '0011': ['مؤهلات أساسية'], '0021': ['محو الأمية'], '0031': ['مهارات شخصية'],
}
ANCHORS_N = {k: [norm(w) for w in v] for k, v in ANCHORS.items()}

# ---------- دلالة العنوان ----------
TITLE_GENRE = {
    '02': ['روايه','روايات','قصه','قصص','ديوان','دواوين','شعر','مسرحيه','مسرحيات','ادب','ادبي',
           'نقد ادبي','سيره','مذكرات','فلسفه','تاريخ','جغرافيا','لغه','نحو','بلاغه','ترجمه'],
    '0221': ['فقه','تفسير','حديث','عقيده','قران','اصول الفقه','فتوى','شريعه','تجويد','توحيد'],
    '04': ['قانون','اداره','محاسبه','اقتصاد','تمويل','مصرفيه','تسويق','اعمال','ضريبه','مراجعه'],
    '05': ['رياضيات','فيزياء','كيمياء','احياء','احصاء','جيولوجيا','فلك'],
    '06': ['حاسوب','برمجه','معلوماتيه','شبكات','ذكاء اصطناعي','قواعد بيانات','امن سيبراني'],
    '07': ['هندسه','معمار','بناء','تصنيع','ميكانيكا','كهرباء','الكترونيات','مدني'],
    '08': ['زراعه','نبات','حيوان','بيطره','غابات','اسماك'],
    '09': ['طب','تمريض','صيدله','اسنان','جراحه','علاج','وبائيات','تشريح'],
    '01': ['تعليم','تربيه','مناهج','تقويم تربوي'],
    '03': ['اجتماع','سياسه','اعلام','صحافه','انثروبولوجيا'],
}
_TG_N = {c: [norm(k) for k in kws] for c, kws in TITLE_GENRE.items()}

def genre_code(text):
    t = norm(text or '')
    if not t:
        return None
    best = None
    for code, kws in _TG_N.items():
        for kw in kws:
            if kw and kw_boundary_hit(t, kw):
                if best is None or len(kw) > len(best[1]):
                    best = (code, kw)
    return best[0] if best else None

_KWS_BY_CODE = {c: set(kws) for c, kws in RULES_N}

def _has(t, w):
    """مطابقة بحدود كلمة تتحمّل «ال» التعريف."""
    if not w:
        return False
    return re.search(r'(?<![\w\u0621-\u064A])(?:ال)?' + re.escape(w) + r'(?![\w\u0621-\u064A])', t) is not None

# ---------- الكلمات المشتركة دلالياً: كل كلمة ليها سياق إيجابي ----------
HOMONYMS = {
 'التربيه': {'0111': ['مناهج','تدريس','مدرسه','معلم','طلاب','تعليمي'], '1014': ['رياضيه','بدنيه','حركيه','لاعب']},
 'مهارات': {'0417': ['عمل','توظيف','مهني'], '0923': ['ارشاد','حياتيه','اجتماعيه'], '0111': ['تدريس','تعلم']},
 'اللغه': {'0232': ['عربيه','انجليزيه','لسانيات','نحو','بلاغه','ادب','لغوي']},
 'التعليم': {'0111': ['مناهج','مدرسه','جامعه','معلم','طلاب','تعليمي','جوده']},
 'الرياضه': {'1014': ['بدنيه','لاعب','مباراه','لياقه','تدريب','انديه']},
 'القانون': {'0421': ['تشريع','قضائي','محكمه','جنائي','مدني','دستور','قانوني']},
 'الاعلام': {'0321': ['صحافه','اخبار','قناه','ميديا','جماهيري']},
 'الاداره': {'0413': ['اعمال','جوده','مشروع','تنظيم','اداري']},
 'المعلومات': {'0322': ['مكتبات','ارشيف','مصادر','فهرسه'], '0411': ['محاسبيه','ماليه'], '0612': ['نظم','حاسوب','شبكات']},
 'الخدمه': {'0923': ['اجتماعيه','ارشاد'], '1013': ['فندق','مطعم','سياحي'], '0413': ['مدنيه','عامه']},
 'الحديث': {'0221': ['نبوي','شريف','سند','رواه','محدث','اسناد']},
 'المجتمع': {'0314': ['مدني','محلي','تكافل','اجتماعي','ريفي']},
 'المراه': {'0314': ['حقوق','مشاركه','تمكين','نوع','تمييز']},
 'الاتصال': {'0321': ['جماهيري','اعلام','صحافه'], '0612': ['شبكات','بيانات','لاسلكي']},
 'الصحه': {'0912': ['عامه','نفسيه','مهني','رعايه','طبيه','مرض']},
 'الامن': {'1032': ['قومي','داخلي','شرطه','حمايه','عسكري'], '0613': ['معلومات','سيبراني']},
 'البيئه': {'0521': ['تلوث','نظام بيئي','مناخي','حمايه البيئه','بيئيه']},
 'الاستثمار': {'0412': ['مالي','اسهم','بورصه','تمويل','اقتصادي']},
 'التاريخ': {'0222': ['حقبه','قرن','دوله','حضاره','تاريخي']},
 'الاثار': {'0222': ['حفائر','تنقيب','نقود','معابد','مقابر','اثري','متاحف'], '0221': ['حديث','سند','صحاح','روايه']},
 'الجوده': {'0413': ['اداره','شامل','معايير','ضبط']},
 'الشعر': {'0232': ['ادب','قصيده','ديوان','شاعر','عمودي','نثر'], '1012': ['تساقط','فروه','علاج']},
 'الحمايه': {'1032': ['مدنيه','امن','شرطه'], '0421': ['جنائيه','قانونيه','دستوريه']},
 'التصميم': {'0212': ['ازياء','داخلي','صناعي','جرافيك'], '0731': ['عماره','عمراني','مدن']},
 'الطفل': {'0922': ['رياض','حضانه','روضه','ما قبل المدرسه','اطفال']},
 'التخطيط': {'0731': ['عمراني','مدن','اقليمي'], '0413': ['استراتيجي','تشغيلي']},
 'المخاطر': {'0412': ['مالي','ائتمان','استثمار','تامين'], '1022': ['مهني','سلامه']},
 'الفن': {'0213': ['جميله','تشكيلي','رسم','نحت'], '0215': ['مسرح','موسيقى','اداء']},
 'الطاقه': {'0713': ['كهربائيه','متجدده','شمسيه','رياح']},
 'التنظيم': {'0413': ['اداري','مؤسسي','عمل','دولي']},
}
HOMONYMS_N = {norm(k): {c: [norm(x) for x in v] for c, v in d.items()} for k, d in HOMONYMS.items()}

def homonym_ok(word, t):
    """الكلمة المشتركة مسموحة بس لو فيه سياق إيجابي — بيرجّع set الأكواد المسموحة أو None."""
    ctx = HOMONYMS_N.get(word)
    if not ctx:
        return None
    return {c for c, words in ctx.items() if any(_has(t, x) for x in words)}


_KW_INDEX = {}
for _c, _kws in RULES_N:
    for _kw in _kws:
        _KW_INDEX.setdefault(_kw, []).append((_c, _kw))

# أنكور يدوي (اعتمده المولى ٦:٤٨ م) للأكواد اللي مالهاش دليل من الجداول
ANCHORS.update({
    '1041': ['سكة حديد','السكك الحديدية','النقل البحري','النقل الجوي','النقل البري','النقل الحضري',
             'النقل العام','النقل الجماعي','نقل متعدد الوسائط','حوادث المرور','حركة المرور','شبكة الطرق',
             'الميناء البحري','قطاع الطيران','خطوط جوية','طرق سريعة'],
    '1031': ['قوات مسلحة','دفاع وطني','كلية حربية','استراتيجية عسكرية','عمليات عسكرية','أمن قومي','تسليح الجيش'],
    '0541': ['حساب التفاضل','تحليل رياضي','تحليل عددي','معادلات تفاضلية','إحصاء رياضي','بحوث العمليات','هندسة تحليلية'],
    '0916': ['مستحضر صيدلي','علم الأدوية','أشكال جرعية','تركيبات دوائية','صيدلة إكلينيكية','صيدلانيات'],
    '0922': ['الطفولة المبكرة','رياض أطفال','رعاية الطفل','رعاية الشباب','دور الحضانة'],
    '1015': ['وكالة سفر','وكالات السفر','إرشاد سياحي','مقصد سياحي','تراث سياحي','تنشيط سياحي'],
    '1013': ['إدارة فندقية','خدمات غذائية','إسكان فندقي','ضيافة فندقية'],
    '0414': ['سلوك المستهلك','بحوث التسويق','علامة تجارية','علاقات عامة'],
    '1011': ['تدبير منزلي','اقتصاد منزلي','إدارة منزلية','خدمات منزلية','ربة المنزل','إدارة المسكن'],
    '0723': ['صباغة الأقمشة','تصنيع الملابس','صناعة الغزل','الألياف النسيجية'],
    '0611': ['استخدام الحاسوب','مهارات الحاسوب','الحاسوب في التعليم','الرخصة الدولية','محو الأمية الرقمية'],
    '0114': ['إعداد المعلم','إعداد معلم','تدريب المعلمين','برامج إعداد المعلمين'],
    '1012': ['العناية بالشعر','العناية بالبشرة','صالون تجميل','صالونات التجميل','تصفيف الشعر'],
    '0231': ['اكتساب اللغة','اكتساب اللغة الثانية','اللغة الأم','نمو اللغة','تعلم اللغة الأولى'],
    '0211': ['سمعي بصري','إنتاج تلفزيوني','إنتاج إذاعي','تصوير سينمائي','إنتاج فيلم'],
    '1021': ['صرف صحي','مياه الشرب','النظافة العامة','إدارة المخلفات البلدية','جمع القمامة','الصحة البيئية'],
    '0214': ['حرف يدوية','أشغال يدوية','صناعات تقليدية','سجاد يدوي'],
    '0917': ['طب تقليدي','طب شعبي','طب بديل','أعشاب طبية','العلاج بالأعشاب'],
    '0417': ['مهارات العمل','مهارات التوظيف','التدريب المهني','ريادة الأعمال'],
    '0415': ['أعمال مكتبية','إدارة المكاتب'],
    '0522': ['بيئات برية','الحياة الفطرية','محميات طبيعية','تنوع بيولوجي','نباتات برية','حياة برية'],
    '0416': ['بيع بالجملة','تجارة الجملة','سلاسل التجزئة','منافذ البيع'],
})

BANNED_ANCHOR = {'vehicle','traffic','antenna','highway','system','network','transport','bus','port','rail','logistics','logistic','freight','shipping','mobility','supply',
    'نقل','مواصلات','مرور','طريق','طرق','مركبة','سيارة','شحن','لوجستي','لوجستية','ميناء','مواني','قطار','طيران'}
ANCHORS = {c: [k for k in ks if ' ' in str(k).strip() and str(k).strip().lower() not in BANNED_ANCHOR]
           for c, ks in ANCHORS.items()}
ANCHORS = {c: ks for c, ks in ANCHORS.items() if ks}
_ANCH_INDEX = {}
for _c, _al in ANCHORS_N.items():
    _ks = _KWS_BY_CODE.get(_c, set())
    for _a in _al:
        _w = str(_a).strip()
        if ' ' not in _w:
            continue
        if _w.lower() in BANNED_ANCHOR:
            continue
        if _w not in _ks:
            _ANCH_INDEX.setdefault(_w, []).append(_c)
for _c, _al in ANCHORS.items():
    for _w in _al:
        _w = norm(str(_w).strip())
        if ' ' in _w and _w.lower() not in BANNED_ANCHOR and _c not in _ANCH_INDEX.get(_w, []):
            _ANCH_INDEX.setdefault(_w, []).append(_c)

def _mkpat(keys):
    if not keys:
        return None
    alt = '|'.join(re.escape(w) for w in sorted(keys, key=len, reverse=True))
    return re.compile(r'(?<![\w\u0621-\u064A])(?:ال)?(?:' + alt + r')(?![\w\u0621-\u064A])')

KW_PAT = _mkpat(_KW_INDEX.keys())
ANCH_PAT = _mkpat(_ANCH_INDEX.keys())

# ---------- مؤهّلات لا تصنّف لوحدها ----------
QUALIFIERS = set(norm(w) for w in [
 'الذكاء الاصطناعي','artificial intelligence','التعلم الآلي','machine learning','data science','علم البيانات',
 'انترنت الاشياء','internet of things','البيانات الضخمة','big data','الرقمنة','digitalization','التحول الرقمي',
 'digital transformation','الاستدامة','sustainability','الحوكمة','governance','الجودة','quality',
 'المخاطر','risk','risk management','الامن السيبراني','cybersecurity','cyber security','blockchain','البلوك تشين',
])

def _scan_text(text):
    """يرجّع (strong, weak): strong=(code,kw,how) وweak=(code,kw). مسح واحد للنص."""
    t = norm(text or '')
    if not t:
        return None, None
    hits = defaultdict(list)
    for m in KW_PAT.finditer(t):
        w = m.group(0)
        for cand in ((w, w[2:]) if w.startswith('ال') else (w,)):
            for code, kw in _KW_INDEX.get(cand, ()):
                if kw in QUALIFIERS:
                    continue
                hits[code].append(kw)
    anch_codes = set(); anch_kw = {}
    if ANCH_PAT is not None:
        for m in ANCH_PAT.finditer(t):
            w = m.group(0)
            for cand in ((w, w[2:]) if w.startswith('ال') else (w,)):
                for code in _ANCH_INDEX.get(cand, ()):
                    anch_codes.add(code)
                    anch_kw.setdefault(code, w)
    if not hits and not anch_codes:
        return None, None
    for _c, _w in anch_kw.items():
        if _c not in hits:
            hits[_c] = [_w]
    for code, ks in list(hits.items()):
        keep = []
        for k in ks:
            ok = homonym_ok(k, t)
            if ok is None or code in ok:
                keep.append(k)
        if keep:
            hits[code] = keep
        else:
            del hits[code]
    strong = None
    weak = None
    for code, ks in hits.items():
        comp = [k for k in ks if ' ' in k or k in TITLE_OK]
        if code in anch_codes:
            cand = max(ks, key=len)
            if strong is None or len(cand) > len(strong[1]):
                strong = (code, cand, 'مرساة')
        elif comp:
            cand = max(comp, key=len)
            if strong is None or len(cand) > len(strong[1]):
                strong = (code, cand, 'عبارة')
        elif len(ks) >= 2:
            if strong is None or len(ks[0]) > len(strong[1]):
                strong = (code, ks[0], 'كلمتان')
        elif weak is None:
            weak = (code, ks[0])
    return strong, weak

def classify_full(fields, title=None):
    """يرجّع (code, kind, reason): kind = src | anchor | weak | none."""
    weak_seen = None
    for fname, text in fields:
        strong, weak = _scan_text(text)
        if strong:
            return strong[0], 'src', f'{fname}:{strong[1]} ({strong[2]})'
        if weak and weak_seen is None:
            weak_seen = (weak[0], f'{fname}:{weak[1]}')
    strong, weak = _scan_text(title or '')
    if strong:
        return strong[0], 'anchor', f'title:{strong[1]} ({strong[2]})'
    if weak and weak_seen is None:
        weak_seen = (weak[0], f'title:{weak[1]}')
    if weak_seen:
        return None, 'weak', weak_seen[1]
    return None, 'none', ''

def title_match(text):
    """تصنيف من العنوان: عبارات مركّبة فقط (بحدود كلمة)، بلا كلمات مفردة عامة."""
    t = norm(text)
    if not t:
        return None, None
    best = None
    for code, kws in RULES_N:
        for kw in kws:
            if ' ' not in kw:
                continue
            if not kw_boundary_hit(t, kw):
                continue
            if best is None or len(kw) > len(best[1]):
                best = (code, kw)
    return (best[0], best[1]) if best else (None, None)

def match(text):
    """يرجع (كود، الكلمة المطابقة) أو (None, None). يطابق حدود الكلمة."""
    t = norm(text)
    if not t:
        return None, None
    for code, kws in RULES_N:
        for kw in kws:
            if kw_boundary_hit(t, kw):
                return code, kw
    return None, None


def kw_boundary_hit(t, kw):
    """تطابق بحدود كلمة (يشتغل مع العبارات المركبة كمان)."""
    if not kw:
        return False
    return re.search(r'(?<![\w\u0621-\u064A])' + re.escape(kw) + r'(?![\w\u0621-\u064A])', t) is not None

def classify(fields, title=None):
    """fields: [(اسم الحقل, نص)]. أول حقل صريح يعطي مطابقة يفوز؛ ثم العنوان كدليل أخير."""
    for fname, text in fields:
        code, kw = match(text)
        if code:
            return code, fname, kw
    if title:
        code, kw = title_match(title)
        if code:
            return code, 'title', kw
    return None, None, None

def rd(p):
    if os.path.exists(p + '.gz'):
        return json.load(gzip.open(p + '.gz', 'rt', encoding='utf-8'))
    if os.path.exists(p):
        return json.load(open(p, encoding='utf-8'))
    return None

def stems(rel):
    """جذور شرائح بدون تكرار: المجلد فيه .json و .json.gz لنفس الشريحة،
    وglob('*.json*') كان بيقرأ كل شريحة مرتين فيضاعف العدّادات."""
    best = {}
    for f in glob.glob(os.path.join(ROOT, rel, '*.json*')):
        stem = f[:-3] if f.endswith('.gz') else f
        if stem not in best or f.endswith('.gz'):
            best[stem] = f
    return sorted(best)

def load_map(name):
    try:
        return json.load(open(os.path.join(ROOT, 'build', name), encoding='utf-8'))
    except Exception:
        return {}

DEPT_MAP = load_map('dept_map.json')
JOUR_MAP = load_map('journal_map.json')
# التصنيف المدمج من وكيل التصنيف (id → كود ISCED): له الأولوية على قواعد الكلية/القسم
ISCED_MERGED = load_map('isced_merged.json') or {}
# تصنيف آلي لكتب (id → كود عريض) — بيفوز على قواعد الموضوع لو موجود
BOOKS_AUTO = load_map('isced_books_auto.json') or {}
ARTICLES_AUTO = load_map('isced_articles_auto.json') or {}
SUBJ_MAP = load_map('subject_map.json')
# قاعدة v2: قاموس الأسماء (اسم الوحدة مجال صريح + اتعدّى اختبار الاتساع)
_NAME_D = load_map('name_dept.json') or {}
_NAME_J = load_map('name_journal.json') or {}
PROV = {}

# لغة السجل ككود قصير (ar/en/fr/…) — الفلتر في صفحة التصنيف بيقراها من العمود التاسع
LANGMAP = {'العربية': 'ar', 'الإنجليزية': 'en', 'الفرنسية': 'fr', 'الألمانية': 'de', 'الإسبانية': 'es',
           'التركية': 'tr', 'الفارسية': 'fa', 'الأوردية': 'ur', 'الإيطالية': 'it', 'الروسية': 'ru',
           'arabic': 'ar', 'english': 'en', 'french': 'fr', 'german': 'de', 'spanish': 'es',
           'turkish': 'tr', 'persian': 'fa', 'urdu': 'ur', 'italian': 'it', 'russian': 'ru',
           'ar': 'ar', 'en': 'en', 'fr': 'fr', 'de': 'de', 'es': 'es', 'tr': 'tr', 'fa': 'fa',
           'ur': 'ur', 'it': 'it', 'ru': 'ru', 'other': 'other'}


def lang_code(v):
    s = str(v or '').strip()
    return LANGMAP.get(s) or LANGMAP.get(s.lower()) or ''

def pick(mp, key, tag, title):
    k = (key or '').strip()
    if k and k in mp:
        return mp[k], tag
    c, kind, _ = classify_full([], title)
    if c:
        return c, 'anchor'
    g = genre_code(title)
    if g:
        return g, 'genre'
    if kind == 'weak':
        return None, 'weak'
    return None, ''

def main():
    out = {'taxonomy': {'broad': BROAD, 'narrow': NARROW, 'detail': DETAIL}, 'counts': {}, 'samples': []}
    lists = defaultdict(list)  # code -> [[type,id,title,extra], ...]
    # ---------- الرسائل ----------
    t_cnt = Counter(); t_by = Counter(); t_samples = []
    dp = os.path.join(ROOT, 'data', 'digital-collections.json')
    digital_ids = {r['id'] for r in rd(dp)} if os.path.isfile(dp) else set()
    for f in ([] if os.environ.get('ISCED_SKIP_THESES') else stems('data/rec')):
        recs = rd(f)
        if not recs:
            continue
        for rid, d in recs.items():
            _is_digital = rid in digital_ids
            _dep = (d[4] or '')
            if _dep.strip() not in DEPT_MAP and _dep.strip() in _NAME_D:
                code, fld = _NAME_D[_dep.strip()], 'src_name'
            else:
                code, fld = pick(DEPT_MAP, _dep, 'src_dept', (d[0] or d[1]))
            if ISCED_MERGED.get(rid):
                code, fld = ISCED_MERGED[rid], 'merged'
            if _is_digital:
                code, fld = None, 'digital'
            kw = fld
            PROV['t' + rid] = (code or '', fld)
            if code:
                t_cnt[code] += 1; t_by[(code, fld)] += 1
            else:
                t_cnt[''] += 1
            lists[code or 'unc'].append(['t', rid, d[0] or '', d[5] or '', (d[2] or '') if len(d) > 2 else '', (d[6] or '') if len(d) > 6 else '', (d[7] or '') if len(d) > 7 else '', (d[15] or '') if len(d) > 15 else '', lang_code(d[8] if len(d) > 8 else '')])
            if len(t_samples) < 40 and code and rid.endswith(('1', '5')):
                t_samples.append({'type': 'thesis', 'id': rid, 'title': d[0][:70], 'code': code, 'field': fld, 'keyword': kw})
    out['counts']['theses'] = {'total': sum(t_cnt.values()), 'classified': sum(v for k, v in t_cnt.items() if k), 'by_code': dict(t_cnt)}
    # ---------- الكتب ----------
    b_cnt = Counter(); b_samples = []
    for f in ([] if os.environ.get('ISCED_SKIP_BOOKS') else stems('data/books/meta')):
        arr = rd(f)
        if not isinstance(arr, list):
            continue
        for r in arr:
            code, fld = pick(SUBJ_MAP, (r[8] if len(r) > 8 else ''), 'src_subject', r[1] if len(r) > 1 else '')
            if BOOKS_AUTO.get(r[0]):
                code, fld = BOOKS_AUTO[r[0]], 'auto'
            kw = fld
            PROV['b' + r[0]] = (code or '', fld)
            b_cnt[code or ''] += 1
            lists[code or 'unc'].append(['b', r[0], r[1] or '', ((r[12] if len(r) > 12 else '') or (r[3] if len(r) > 3 else '') or ''), (r[2] if len(r) > 2 else '') or '', r[5] if len(r) > 5 else '', (r[3] if len(r) > 3 else '') or '', (r[10] if len(r) > 10 else '') or '', lang_code(r[6] if len(r) > 6 else '')])
            if len(b_samples) < 40 and code and len(b_samples) % 9 == 0:
                b_samples.append({'type': 'book', 'id': r[0], 'title': (r[1] or '')[:70], 'code': code, 'field': fld, 'keyword': kw})
    out['counts']['books'] = {'total': sum(b_cnt.values()), 'classified': sum(v for k, v in b_cnt.items() if k), 'by_code': dict(b_cnt)}
    # ---------- المقالات ----------
    a_cnt = Counter(); a_samples = []
    _ART_STEMS = [] if os.environ.get('ISCED_SKIP_ARTS') else stems('data/art/meta')
    _A0 = int(os.environ.get('ISCED_ART_FROM', '0') or 0)
    _A1 = int(os.environ.get('ISCED_ART_TO', '0') or 0) or len(_ART_STEMS)
    for f in _ART_STEMS[_A0:_A1]:
        arr = rd(f)
        if not isinstance(arr, list):
            continue
        for r in arr:
            _jr = (r[3] if len(r) > 3 else '')
            if _jr.strip() not in JOUR_MAP and _jr.strip() in _NAME_J:
                code, fld = _NAME_J[_jr.strip()], 'src_name'
            else:
                code, fld = pick(JOUR_MAP, _jr, 'src_journal', r[1] if len(r) > 1 else '')
            if ARTICLES_AUTO.get(r[0]):
                code, fld = ARTICLES_AUTO[r[0]], 'auto'
            kw = fld
            PROV['a' + r[0]] = (code or '', fld)
            if code and fld == 'title' and len([x for x in a_samples if x.get('field') == 'title']) < 20:
                a_samples.append({'type': 'article', 'id': r[0], 'title': (r[1] or '')[:90], 'code': code, 'field': fld, 'keyword': kw})
            a_cnt[code or ''] += 1
            lists[code or 'unc'].append(['a', r[0], r[1] or '', r[3] or '', (r[2] if len(r) > 2 else '') or '', (r[8] if len(r) > 8 else '') or '', (r[7] if len(r) > 7 else '') or '', (r[10] if len(r) > 10 else '') or '', lang_code(r[9] if len(r) > 9 else '')])
            if len(a_samples) < 40 and code and len(a_samples) % 11 == 0:
                a_samples.append({'type': 'article', 'id': r[0], 'title': (r[1] or '')[:70], 'code': code, 'field': fld, 'keyword': kw})
    out['counts']['articles'] = {'total': sum(a_cnt.values()), 'classified': sum(v for k, v in b_cnt.items() if k) and sum(v for k, v in a_cnt.items() if k), 'by_code': dict(a_cnt)}
    out['samples'] = t_samples[:12] + b_samples[:12] + a_samples[:12]
    _MRG = os.environ.get('ISCED_MERGED_ROWS')
    if _MRG:
        _d = json.load(open(_MRG, encoding='utf-8'))
        for _c, _rows in (_d.get('lists') or {}).items():
            lists[_c] = _rows
        PROV.update(_d.get('prov') or {})
        for _kind, _key in (('t', 'theses'), ('b', 'books'), ('a', 'articles')):
            _by = Counter()
            for _c, _rows in lists.items():
                _n = sum(1 for _r in _rows if _r[0] == _kind)
                if _n:
                    _by[_c] = _n
            out['counts'][_key] = {'total': sum(_by.values()),
                                   'classified': sum(v for k, v in _by.items() if k),
                                   'by_code': dict(_by)}
        out['samples'] = []
    # ---------- ملفات القوائم لكل كود ----------
    # كتابة في مجلد مؤقت ثم تبديل ذرّي: لو الجولة اتقتلت في النص، الملفات القديمة تفضل مكانها
    _OUT = os.environ.get('ISCED_OUT')
    if _OUT:
        os.makedirs(_OUT, exist_ok=True)
        with open(os.path.join(_OUT, '_counts.json'), 'w', encoding='utf-8') as fh:
            json.dump({'counts': out['counts'], 'lists': {c: len(r) for c, r in lists.items()},
                       'samples': out['samples'], 'taxonomy': out['taxonomy']}, fh, ensure_ascii=False)
        for code, rows in lists.items():
            with open(os.path.join(_OUT, code + '.json'), 'w', encoding='utf-8') as fh:
                json.dump(rows, fh, ensure_ascii=False, separators=(',', ':'))
        with open(os.path.join(_OUT, '_prov.json'), 'w', encoding='utf-8') as fh:
            json.dump(PROV, fh, ensure_ascii=False, separators=(',', ':'))
        print('ISCED_OUT wrote', len(lists), 'lists to', _OUT)
        return
    ldir = os.path.join(ROOT, 'data', 'isced.tmp')
    final_dir = os.path.join(ROOT, 'data', 'isced')
    if os.path.isdir(ldir):
        shutil.rmtree(ldir)
    os.makedirs(ldir, exist_ok=True)
    for code, rows in lists.items():
        payload = rows[:5000] if code == 'unc' else rows  # قائمة «غير مصنّف» مقتطعة للأداء
        with open(os.path.join(ldir, code + '.json'), 'w', encoding='utf-8') as fh:
            json.dump(payload, fh, ensure_ascii=False, separators=(',', ':'))
    out['list_files'] = {c: len(r) for c, r in lists.items()}
    # كل كود في التصنيف لازم يكون له ملف قائمة — ولو فاضي — عشان صفحته ما تطلبش 404
    for lvl in ('broad', 'narrow', 'detail'):
        for c in (out.get('taxonomy', {}).get(lvl) or {}):
            if c and not os.path.exists(os.path.join(ldir, c + '.json')):
                with open(os.path.join(ldir, c + '.json'), 'w', encoding='utf-8') as fh:
                    json.dump([], fh)
    # تجميع الأبناء: صفحة الكود العريض بتعدّ سجلات كل الأكواد اللي بتبدأ بيه،
    # فلازم ملف القائمة يحتوي نفس السجلات — غير كده العدّاد يقول 187 والفلتر يرجّع 0.
    for lvl in ('broad', 'narrow'):
        for code in (out.get('taxonomy', {}).get(lvl) or {}):
            if not code:
                continue
            rows = []
            for c in list(lists):
                if c.startswith(code):
                    rows.extend(lists[c])
            with open(os.path.join(ldir, code + '.json'), 'w', encoding='utf-8') as fh:
                json.dump(rows, fh, ensure_ascii=False, separators=(',', ':'))
    # ---------- خرائط id/doi → كود ISCED (للفلترة في صفحات البحث) ----------
    for typ, src in (('t', 'tmap'), ('b', 'bmap'), ('a', 'amap')):
        m = {}
        for code, rows in lists.items():
            if code == 'unc':
                continue
            for r in rows:
                if r[0] == typ:
                    m[r[1]] = code
        with open(os.path.join(ldir, src + '.json'), 'w', encoding='utf-8') as fh:
            json.dump(m, fh, ensure_ascii=False, separators=(',', ':'))
        out.setdefault('maps', {})[src] = len(m)
    with open(os.path.join(ldir, 'prov.json'), 'w', encoding='utf-8') as fh:
        json.dump(PROV, fh, ensure_ascii=False, separators=(',', ':'))
    # تبديل ذرّي: المؤقت مكان المنشور
    if os.path.isdir(final_dir):
        shutil.rmtree(final_dir)
    os.replace(ldir, final_dir)
    with open(os.path.join(ROOT, 'data/isced.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    # ---------- تقرير ----------
    for kind in ('theses', 'books', 'articles'):
        c = out['counts'][kind]
        print(f"{kind}: total={c['total']} classified={c['classified']} unclassified={c['total'] - c['classified']} "
              f"({100.0 * (c['total'] - c['classified']) / max(c['total'], 1):.1f}% غير مصنّف)")
    print('--- broad totals across all types')
    tot = Counter()
    for kind in ('theses', 'books', 'articles'):
        for code, n in out['counts'][kind]['by_code'].items():
            if code:
                tot[code[:2]] += n
    for b, n in sorted(tot.items(), key=lambda kv: -kv[1]):
        print(f'  {b} {BROAD.get(b, "?")}: {n}')
    print('--- narrow (theses top)')
    for code, n in sorted(out['counts']['theses']['by_code'].items(), key=lambda kv: -kv[1])[:12]:
        print(f'  {code or "غير مصنّف"}: {n}')

if __name__ == '__main__':
    main()
