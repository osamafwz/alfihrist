"""Conservative routing for explicitly identified mixed collections."""
import re

THESIS_COLLECTION = re.compile(r'\b(?:theses|dissertations|etds)\b|رسائل (?:جامعية|الماجستير|الدكتوراه)', re.I)
THESIS_TITLE = re.compile(r'^(?:(?:doctoral|master[’\']?s|ph\.?d\.?)\s+(?:thesis|dissertation)\b|(?:أطروحة دكتوراه|رسالة ماجستير))', re.I)
DOCUMENT = re.compile(r'\b(?:documents|meeting minutes|correspondence|reports?|letters?|memorand[ua]m?s?)\b|محضر|محاضر|مراسلات|وثائق|تقارير|تقرير', re.I)


def classify(collection, title):
    if THESIS_COLLECTION.search(collection) or THESIS_TITLE.search(title):
        return 'thesis'
    if DOCUMENT.search(collection) or DOCUMENT.search(title):
        return 'document'
    return 'other'


def route(record):
    explicit = record.get('record_type')
    if explicit in {'thesis', 'document', 'other'}:
        return explicit
    # Legacy items already ingested from the mixed AUC digital archive.
    # Do not touch AUC ETDs from the separate institutional repository.
    rid = str(record.get('id') or '')
    if record.get('source') == 'auc-images' or rid.startswith('aucimg-') or re.match(r'^auc-[0-9a-f]{8}-\d+$', rid):
        return classify(str(record.get('collection') or record.get('college') or ''), str(record.get('title') or ''))
    return 'thesis'
