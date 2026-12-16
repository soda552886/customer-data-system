# -*- coding: utf-8 -*-
"""新潤世界都心：由客況與 LINE 文字回條產生週報投影片。"""
from __future__ import annotations

import io
import re
from datetime import date

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches, Pt

NAVY = RGBColor(0x1A, 0x4D, 0x7C)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
INK = RGBColor(0x1E, 0x29, 0x3B)
MUTED = RGBColor(0x64, 0x74, 0x8B)
ZEBRA = RGBColor(0xF4, 0xF8, 0xFB)
TOTAL = RGBColor(0xE8, 0xF0, 0xF8)
SECTION = RGBColor(0xD6, 0xE4, 0xF0)
WEEK_HEAD = RGBColor(0xB4, 0x23, 0x18)
WEEK = RGBColor(0xFD, 0xE8, 0xE8)
WEEK_TOTAL = RGBColor(0xF8, 0xC9, 0xC9)
PIE_COLORS = [
    RGBColor(0x4F, 0x81, 0xBD),
    RGBColor(0xE0, 0x7A, 0x3D),
    RGBColor(0x7D, 0xAA, 0x6A),
    RGBColor(0xF2, 0xC1, 0x4B),
    RGBColor(0x8A, 0x8F, 0x98),
    RGBColor(0x5B, 0xA8, 0xC4),
    RGBColor(0xC0, 0x5A, 0x6A),
    RGBColor(0x6D, 0x28, 0xD9),
    RGBColor(0x3F, 0x62, 0x12),
    RGBColor(0x1D, 0x4E, 0x89),
    RGBColor(0x9A, 0x34, 0x12),
    RGBColor(0x15, 0x5E, 0x75),
    RGBColor(0x85, 0x4D, 0x0E),
    RGBColor(0x3F, 0x3F, 0x46),
    RGBColor(0x4C, 0x1D, 0x95),
    RGBColor(0x0F, 0x76, 0x6E),
]
PRIOR_KEYS = ('來人', '來電', '回訪', '成交')
WEEK_KEYS = ('來人', '來人%', '來電', '回訪', '成交', '成交%')
PRODUCT_BANDS = (
    ('住宅2房(17-23坪)', lambda name: name.startswith('住宅2房')),
    ('住宅3房(30-46坪)', lambda name: name.startswith('住宅3房')),
    ('事務所(15-24坪)', lambda name: name.startswith('事務所1房') or name.startswith('事務所2房')),
    ('事務所(30-47坪)', lambda name: name.startswith('事務所3房')),
    ('店面', lambda name: '店面' in name),
)
BUILDINGS = ('A棟住家', 'A棟事務所', 'B棟事務所', '店面')
MONTH_DETAIL_ORDER = (
    '事務所1房(15坪)',
    '事務所2房(18-24坪)',
    '事務所3房(30-38坪)',
    '事務所3房(46-47坪)',
    '店面(1戶)',
    '事務所小計',
    '住宅2房(17-19坪)',
    '住宅2房(22-23坪)',
    '住宅3房(30-46坪)',
    '住宅小計',
)


class XinrunPackError(ValueError):
    pass


def _num(value):
    if value in (None, ''):
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    text = str(value).replace(',', '').replace('％', '%').strip()
    if text.endswith('%'):
        try:
            return float(text[:-1]) / 100.0
        except ValueError:
            return None
    try:
        return float(text)
    except ValueError:
        return None


def _is_date(value) -> bool:
    return isinstance(value, date)


def fmt_num(value) -> str:
    n = _num(value)
    if n is None:
        return '' if value in (None, '') else str(value).strip()
    if abs(n - round(n)) < 1e-6:
        return f'{int(round(n)):,}'
    text = f'{n:,.1f}'
    return text[:-2] if text.endswith('.0') else text


def fmt_ping(value) -> str:
    n = _num(value)
    if n is None:
        return ''
    if abs(n - round(n)) < 1e-6:
        return f'{int(round(n)):,}'
    return f'{n:,.2f}'.rstrip('0').rstrip('.')


def fmt_pct(value) -> str:
    n = _num(value)
    if n is None:
        return ''
    if abs(n) <= 1.0001:
        n *= 100
    return f'{int(round(n))}%'


def fmt_ratio(part, whole) -> str:
    whole_n = _num(whole)
    part_n = _num(part)
    if not whole_n or part_n is None:
        return ''
    return f'{part_n / whole_n * 100:.2f}%'


def _text(value) -> str:
    if value is None:
        return ''
    return str(value).replace('\n', ' ').strip()


def zh_num(value) -> str:
    digits = '零一二三四五六七八九'
    n = int(value)
    if n < 0:
        return str(value)
    if n < 10:
        return digits[n]
    if n < 20:
        return '十' + (digits[n - 10] if n > 10 else '')
    tens, ones = divmod(n, 10)
    text = digits[tens] + '十'
    if ones:
        text += digits[ones]
    return text


def month_num(label: str):
    text = str(label).replace('份', '')
    found = re.search(r'(\d+)', text)
    if found and '月' in text:
        return int(found.group(1))
    text = text.replace('月', '')
    for name, number in (
        ('十二', 12), ('十一', 11), ('十', 10), ('九', 9), ('八', 8), ('七', 7),
        ('六', 6), ('五', 5), ('四', 4), ('三', 3), ('二', 2), ('一', 1),
    ):
        if text.startswith(name):
            return number
    return None


def _sheet(wb, name: str):
    if name in wb.sheetnames:
        return wb[name]
    for sn in wb.sheetnames:
        if name in sn:
            return wb[sn]
    raise XinrunPackError(f'找不到工作表「{name}」')


def _find_cell(ws, needle: str, *, max_row=30, max_col=20):
    for r in range(1, max_row + 1):
        for c in range(1, max_col + 1):
            if needle in _text(ws.cell(r, c).value):
                return r, c
    return None, None


def _load(raw: bytes, label: str):
    try:
        return load_workbook(io.BytesIO(raw), data_only=True)
    except Exception as exc:
        raise XinrunPackError(f'{label}無法開啟，請上傳 xlsx：{exc}') from exc


def _named_cols(ws, metric_row: int, start: int, names, span: int) -> dict:
    found = {}
    last = min((ws.max_column or start), start + span - 1)
    for c in range(start, last + 1):
        label = _text(ws.cell(metric_row, c).value)
        if label in names and label not in found:
            found[label] = c
    missing = [name for name in names if name not in found]
    if missing:
        raise XinrunPackError(
            f'第 {metric_row} 列從 {get_column_letter(start)} 起找不到{"、".join(missing)}'
        )
    return found


def _values_at(ws, row: int, cols: dict, names) -> dict:
    return {name: ws.cell(row, cols[name]).value for name in names}


def read_week_meta(ws) -> dict:
    week_no = None
    for r in range(1, 6):
        for c in range(1, min(ws.max_column or 1, 70) + 1):
            if _text(ws.cell(r, c).value) == '週數':
                week_no = _num(ws.cell(r, c + 1).value)
                break
        if week_no:
            break
    return {'week_no': int(week_no) if week_no else None}


def read_daily_grid(ws, title: str, stop_title: str) -> dict:
    """來人區域／媒體：前期、每日、本週合計、目前累計。"""
    title_row, _ = _find_cell(ws, title, max_row=80, max_col=3)
    if not title_row:
        raise XinrunPackError(f'客況找不到「{title}」')
    date_row = None
    prior_col = None
    for r in range(title_row, title_row + 8):
        for c in range(1, (ws.max_column or 1) + 1):
            if _text(ws.cell(r, c).value) == '前期累計':
                date_row = r
                prior_col = c
                break
        if date_row:
            break
    if not date_row:
        raise XinrunPackError(f'「{title}」找不到前期累計')
    metric = None
    for r in range(date_row + 1, date_row + 4):
        if _text(ws.cell(r, prior_col).value) == '來人':
            metric = r
            break
    if not metric:
        raise XinrunPackError(f'「{title}」找不到來人欄位')

    week_col = now_col = None
    days = []
    for c in range(1, (ws.max_column or 1) + 1):
        label = _text(ws.cell(date_row, c).value)
        value = ws.cell(date_row, c).value
        if label == '本週合計' and week_col is None:
            week_col = c
        elif label == '目前累計' and now_col is None:
            now_col = c
        elif _is_date(value):
            days.append({
                'col': c,
                'label': f'{value.month}/{value.day}',
                'weekday': _text(ws.cell(date_row + 1, c).value),
            })
    if not days or week_col is None or now_col is None:
        raise XinrunPackError(f'「{title}」缺少每日、本週合計或目前累計')

    prior_cols = _named_cols(ws, metric, prior_col, PRIOR_KEYS, 6)
    week_cols = _named_cols(ws, metric, week_col, WEEK_KEYS, 8)
    now_cols = _named_cols(ws, metric, now_col, WEEK_KEYS, 8)
    day_cols = []
    for day in days:
        day_cols.append(_named_cols(ws, metric, day['col'], PRIOR_KEYS, 4))

    rows = []
    group = ''
    blank = 0
    for r in range(metric + 1, metric + 80):
        raw_a = _text(ws.cell(r, 1).value)
        raw_b = _text(ws.cell(r, 2).value)
        if stop_title and stop_title in raw_a:
            break
        if not raw_a and not raw_b:
            blank += 1
            if blank >= 2 and rows:
                break
            continue
        blank = 0
        if raw_a.replace(' ', '') == '合計' or raw_b.replace(' ', '') == '合計':
            name = '合計'
        else:
            if raw_a and raw_a not in ('媒體',):
                group = raw_a
            name = raw_b or raw_a
        if not name:
            continue
        item = {
            'group': '' if name == '合計' else group,
            'name': name,
            'prior': _values_at(ws, r, prior_cols, PRIOR_KEYS),
            'days': [_values_at(ws, r, cols, PRIOR_KEYS) for cols in day_cols],
            'week': _values_at(ws, r, week_cols, WEEK_KEYS),
            'now': _values_at(ws, r, now_cols, WEEK_KEYS),
        }
        rows.append(item)
        if name == '合計':
            break
    if not rows:
        raise XinrunPackError(f'「{title}」沒有資料列')
    return {'days': days, 'rows': rows}


def read_source_rows(ws) -> dict:
    """名單來源：前期、每日來人、本週合計、目前累計。"""
    header = None
    for r in range(1, min(ws.max_row or 1, 320) + 1):
        if _text(ws.cell(r, 1).value) == '名單來源':
            header = r
            break
    if not header:
        raise XinrunPackError('客況找不到名單來源')
    prior_col = week_col = now_col = None
    days = []
    for c in range(1, (ws.max_column or 1) + 1):
        label = _text(ws.cell(header, c).value)
        value = ws.cell(header, c).value
        if label == '前週累計' and prior_col is None:
            prior_col = c
        elif label == '本週合計' and week_col is None:
            week_col = c
        elif label == '目前累計' and now_col is None:
            now_col = c
        elif _is_date(value):
            days.append({
                'col': c,
                'label': f'{value.month}/{value.day}',
                'weekday': _text(ws.cell(header + 1, c).value),
            })
    if prior_col is None or week_col is None or now_col is None or not days:
        raise XinrunPackError('名單來源缺少前期、每日或本週合計')
    metric = None
    for r in range(header, header + 4):
        if _text(ws.cell(r, prior_col).value) == '來人':
            metric = r
            break
    if not metric:
        raise XinrunPackError('名單來源找不到來人欄')
    rows = []
    for r in range(metric + 1, metric + 20):
        name = _text(ws.cell(r, 1).value).replace(' ', '')
        if not name:
            if rows:
                break
            continue
        rows.append({
            'name': name,
            'prior': ws.cell(r, prior_col).value,
            'days': [ws.cell(r, day['col']).value for day in days],
            'week': ws.cell(r, week_col).value,
            'now': ws.cell(r, now_col).value,
        })
        if name == '合計':
            break
    if not rows:
        raise XinrunPackError('名單來源沒有資料列')
    return {'days': days, 'rows': rows}


def read_cumulative_deals(ws, marker: str) -> list[dict]:
    """年齡、職業或購屋動機的目前累計成交。"""
    title_row = None
    for r in range(1, min(ws.max_row or 1, 260) + 1):
        for c in range(1, 8):
            if marker in _text(ws.cell(r, c).value):
                title_row = r
                break
        if title_row:
            break
    if not title_row:
        raise XinrunPackError(f'客況找不到「{marker}」')
    header = None
    for r in range(title_row, title_row + 4):
        for c in range(1, (ws.max_column or 1) + 1):
            if _text(ws.cell(r, c).value) == '前週累計':
                header = r
                break
        if header:
            break
    if not header:
        raise XinrunPackError(f'「{marker}」找不到前週累計')
    metric = None
    for r in range(header, header + 3):
        if _text(ws.cell(r, 6).value) == '來人':
            metric = r
            break
    if not metric:
        metric = header + 2
    now_col = None
    for c in range(1, (ws.max_column or 1) + 1):
        if _text(ws.cell(header, c).value) == '目前累計':
            now_col = c
            break
    deal_col = None
    if now_col:
        for c in range(now_col, now_col + 6):
            if _text(ws.cell(metric, c).value) == '成交':
                deal_col = c
                break
    if not deal_col:
        raise XinrunPackError(f'「{marker}」找不到目前累計成交')
    rows = []
    for r in range(metric + 1, metric + 30):
        name = _text(ws.cell(r, 1).value)
        if not name:
            if rows:
                break
            continue
        if '分析' in name:
            break
        rows.append({'name': name.replace(' ', ''), 'deals': _num(ws.cell(r, deal_col).value) or 0})
        if name.replace(' ', '') == '合計':
            break
    if not rows:
        raise XinrunPackError(f'「{marker}」沒有資料列')
    return rows


def read_unit_summary(ws) -> dict:
    """房型分析右側彙總（簽約或銷售）。"""
    header_at = None
    for r in range(1, 15):
        for c in range(18, 45):
            label = _text(ws.cell(r, c).value)
            if '已簽約戶數' in label or '已售戶數' in label:
                header_at = (r, c, '簽約' if '簽約' in label else '銷售')
                break
        if header_at:
            break
    if not header_at:
        raise XinrunPackError(f'「{ws.title}」找不到已售或已簽約戶數')
    _, unit_col, kind = header_at
    name_col = unit_col - 5
    rows = []
    for r in range(header_at[0] + 1, header_at[0] + 36):
        name = _text(ws.cell(r, name_col).value)
        units = ws.cell(r, unit_col).value
        if not name or name in ('房型分析',):
            continue
        if _num(units) is None and name not in ('車位', '總計'):
            continue
        rows.append({
            'name': name,
            'units': units,
            'ratio': ws.cell(r, unit_col + 2).value,
            'total': ws.cell(r, unit_col + 4).value,
            'amount': ws.cell(r, unit_col + 6).value,
            'ping': ws.cell(r, unit_col + 8).value,
            'ping_ratio': ws.cell(r, unit_col + 10).value,
            'plan_ping': ws.cell(r, unit_col + 12).value,
        })
    if not rows:
        raise XinrunPackError(f'「{ws.title}」沒有房型彙總')
    return {'kind': kind, 'rows': rows}


def _product_band(kind: str) -> str:
    for label, pred in PRODUCT_BANDS:
        if pred(kind):
            return label
    return ''


def _building_of(unit, use: str, kind: str) -> str:
    if '店面' in kind or use == '店面':
        return '店面'
    building = str(unit or '')[:1]
    if building == 'A' and use == '住宅':
        return 'A棟住家'
    if building == 'A':
        return 'A棟事務所'
    if building == 'B':
        return 'B棟事務所'
    return ''


def _supply_map(unit_rows) -> dict:
    supply = {}
    for label, pred in PRODUCT_BANDS:
        picked = [
            _num(row['total']) or 0
            for row in unit_rows
            if pred(row['name']) and row['name'] not in ('合計', '總計')
        ]
        supply[label] = sum(picked)
    total = next((_num(row['total']) for row in unit_rows if row['name'] == '總計'), None)
    supply['合計'] = total if total is not None else sum(supply.values())
    supply['A棟住家'] = supply['住宅2房(17-23坪)'] + supply['住宅3房(30-46坪)']
    supply['店面'] = supply['店面']
    if supply['住宅2房(17-23坪)'] <= 0 or not supply['合計']:
        raise XinrunPackError('房型分析找不到住宅總戶數')
    return supply


def _ledger_stop(ws) -> int:
    """主清單到「合計」為止。後面的未報戶是另一區，同一戶可能再抄一次。"""
    last = (ws.max_row or 1) + 1
    for r in range(2, last):
        if _text(ws.cell(r, 1).value) in ('合計', '未報戶'):
            return r
        if _text(ws.cell(r, 5).value) == '未報戶':
            return r
    return last


def _count_channels(ws, date_col: int) -> tuple[dict, dict]:
    products = {}
    buildings = {}
    stop = _ledger_stop(ws)
    for r in range(2, stop):
        unit = ws.cell(r, 6).value
        if not unit or not _is_date(ws.cell(r, date_col).value):
            continue
        seller_raw = _text(ws.cell(r, 16).value)
        seller = '新潤' if seller_raw == '業主' else '得意佳' if seller_raw == '代銷' else ''
        if not seller:
            continue
        kind = _text(ws.cell(r, 12).value)
        use = _text(ws.cell(r, 11).value)
        band = _product_band(kind)
        if band:
            products[(band, seller)] = products.get((band, seller), 0) + 1
        building = _building_of(unit, use, kind)
        if building:
            buildings[(building, seller)] = buildings.get((building, seller), 0) + 1
    return products, buildings


def _anchor_pair(ws, needle: str):
    for r in range(1, 25):
        for c in range(1, min(ws.max_column or 1, 50) + 1):
            if needle not in _text(ws.cell(r, c).value):
                continue
            nums = []
            for k in range(c, c + 16):
                raw = ws.cell(r, k).value
                if isinstance(raw, str):
                    continue
                number = _num(raw)
                if number is not None:
                    nums.append(number)
            if len(nums) >= 4:
                return {'dejia': nums[0], 'xinrun': nums[3]}
    return None


def _channel_lines(counts: dict, names, supply: dict) -> list[dict]:
    lines = []
    xinrun_sum = dejia_sum = 0
    for name in names:
        xinrun = counts.get((name, '新潤'), 0)
        dejia = counts.get((name, '得意佳'), 0)
        xinrun_sum += xinrun
        dejia_sum += dejia
        house = supply.get(name)
        lines.append({'name': name, 'supply': house, 'xinrun': xinrun, 'dejia': dejia})
    lines.append({
        'name': '合計',
        'supply': supply.get('合計'),
        'xinrun': xinrun_sum,
        'dejia': dejia_sum,
    })
    return lines


def read_channels(ws, unit_rows) -> dict:
    supply = _supply_map(unit_rows)
    building_supply = {
        'A棟住家': supply.get('A棟住家'),
        'A棟事務所': None,
        'B棟事務所': None,
        '店面': supply.get('店面'),
        '合計': supply.get('合計'),
    }
    deal_products, deal_buildings = _count_channels(ws, 3)
    sign_products, sign_buildings = _count_channels(ws, 5)
    deal_anchor = _anchor_pair(ws, '得意佳銷售累計成交')
    sign_anchor = _anchor_pair(ws, '得意佳銷售累計簽約')
    packed = {
        'deal': {
            'products': _channel_lines(deal_products, [label for label, _ in PRODUCT_BANDS], supply),
            'buildings': _channel_lines(deal_buildings, BUILDINGS, building_supply),
        },
        'sign': {
            'products': _channel_lines(sign_products, [label for label, _ in PRODUCT_BANDS], supply),
            'buildings': _channel_lines(sign_buildings, BUILDINGS, building_supply),
        },
    }
    _check_anchor('成交', packed['deal']['products'], deal_anchor)
    _check_anchor('簽約', packed['sign']['products'], sign_anchor)
    return packed


def _check_anchor(label: str, lines: list[dict], anchor):
    if not anchor:
        return
    total = next(line for line in lines if line['name'] == '合計')
    if total['xinrun'] != int(anchor['xinrun']) or total['dejia'] != int(anchor['dejia']):
        raise XinrunPackError(
            f'{label}戶數與總表合計不一致：'
            f'新潤 {total["xinrun"]}、得意佳 {total["dejia"]}，'
            f'總表為新潤 {int(anchor["xinrun"])}、得意佳 {int(anchor["dejia"])}'
        )


def _month_base(ws) -> int:
    for r in range(1, 12):
        for c in range(1, 20):
            if _text(ws.cell(r, c).value) == '月份':
                return c
    raise XinrunPackError(f'「{ws.title}」找不到月份')


def read_recent_months(ws, limit: int = 3) -> dict:
    base = _month_base(ws)
    months = []
    total = None
    r = 1
    max_row = ws.max_row or 1
    while r <= max_row:
        label = _text(ws.cell(r, base).value)
        office_name = _text(ws.cell(r, base + 1).value)
        if re.fullmatch(r'\d+月份', label or ''):
            block = []
            k = r
            while k <= max_row and k <= r + 10:
                if k > r and re.fullmatch(r'\d+月份', _text(ws.cell(k, base).value) or ''):
                    break
                name = _text(ws.cell(k, base + 1).value)
                if name == '總計':
                    break
                if name:
                    block.append({
                        'office': name,
                        'office_deal': ws.cell(k, base + 2).value,
                        'resid': _text(ws.cell(k, base + 3).value),
                        'resid_deal': ws.cell(k, base + 4).value,
                        'office_sign': ws.cell(k, base + 6).value,
                        'resid_sign': ws.cell(k, base + 8).value,
                    })
                if name == '小計':
                    k += 1
                    break
                k += 1
            number = month_num(label)
            months.append({'label': f'{number}月' if number else label, 'num': number, 'rows': block})
            r = k
            continue
        if office_name == '總計':
            total = {
                'office_deal': _num(ws.cell(r, base + 2).value),
                'res_deal': _num(ws.cell(r, base + 4).value),
                'office_sign': _num(ws.cell(r, base + 6).value),
                'res_sign': _num(ws.cell(r, base + 8).value),
            }
        r += 1
    if len(months) < 1:
        raise XinrunPackError('成交簽約戶數分析沒有月份')
    return {'months': months[-limit:], 'total': total}


def read_month_money(ws) -> dict:
    found = {}
    current = None
    for r in range(1, (ws.max_row or 1) + 1):
        label = _text(ws.cell(r, 1).value)
        if label and label not in ('合計', '月份') and '月' in label:
            number = month_num(label)
            if number:
                current = number
            continue
        if label == '合計' and current:
            found[current] = {
                'units': _num(ws.cell(r, 5).value),
                'parks': _num(ws.cell(r, 6).value),
                'money': _num(ws.cell(r, 9).value),
            }
    return found


def parse_customer_book(raw: bytes) -> dict:
    wb = _load(raw, '客況檔')
    try:
        traffic = _sheet(wb, '◎來人電')
        age_ws = _sheet(wb, '◎來人年齡職業分析')
        regions = read_daily_grid(traffic, '來人區域', '來人媒體')
        media = read_daily_grid(traffic, '來人媒體', '')
        meta = read_week_meta(traffic)
        days = regions['days']
        return {
            'regions': regions,
            'media': media,
            'sources': read_source_rows(age_ws),
            'purposes': read_cumulative_deals(age_ws, '購屋動機'),
            'ages': read_cumulative_deals(age_ws, '年齡分析'),
            'occupations': read_cumulative_deals(age_ws, '職業分析'),
            'week_no': meta.get('week_no'),
            'start': days[0]['label'] if days else '',
            'end': days[-1]['label'] if days else '',
        }
    finally:
        wb.close()


def parse_line_book(raw: bytes) -> dict:
    wb = _load(raw, 'LINE文字回條')
    try:
        sign_units = read_unit_summary(_sheet(wb, '房型分析-簽約'))
        months = read_recent_months(_sheet(wb, '成交簽約戶數分析2'))
        deal_money = read_month_money(_sheet(wb, '月統計-銷售'))
        sign_money = read_month_money(_sheet(wb, '月統計-簽約'))
        for month in months['months']:
            deal = deal_money.get(month['num']) or {}
            sign = sign_money.get(month['num']) or {}
            month['deal_units'] = deal.get('units')
            month['deal_parks'] = deal.get('parks')
            month['deal_money'] = deal.get('money')
            month['sign_units'] = sign.get('units')
            month['sign_parks'] = sign.get('parks')
            month['sign_money'] = sign.get('money')
        return {
            'sign_units': sign_units,
            'months': months,
            'channels': read_channels(_sheet(wb, '總表'), sign_units['rows']),
        }
    finally:
        wb.close()


def _set_run(paragraph, text, *, size=12, bold=False, color=INK, align=None):
    paragraph.clear()
    if align is not None:
        paragraph.alignment = align
    run = paragraph.add_run()
    run.text = text
    run.font.name = '微軟正黑體'
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    rpr = run._r.get_or_add_rPr()
    ea = rpr.find(qn('a:ea'))
    if ea is None:
        ea = rpr.makeelement(qn('a:ea'), {})
        rpr.append(ea)
    ea.set('typeface', '微軟正黑體')
    return run


def _blank(prs):
    return prs.slides.add_slide(prs.slide_layouts[6])


def _title(slide, text, subtitle=''):
    box = slide.shapes.add_textbox(Inches(0.32), Inches(0.16), Inches(12.7), Inches(0.38))
    _set_run(box.text_frame.paragraphs[0], text, size=22, bold=True, color=NAVY)
    if subtitle:
        sub = slide.shapes.add_textbox(Inches(0.34), Inches(0.52), Inches(12.6), Inches(0.32))
        _set_run(sub.text_frame.paragraphs[0], subtitle, size=12, color=MUTED)


def _paint(cell, color: RGBColor):
    cell.fill.solid()
    cell.fill.fore_color.rgb = color
    cell.vertical_anchor = MSO_ANCHOR.MIDDLE


def _write_cell(cell, text, *, size=10, bold=False, color=INK, fill=None, align=PP_ALIGN.CENTER, margin=0.04):
    _paint(cell, fill or WHITE)
    cell.margin_left = Inches(margin)
    cell.margin_right = Inches(margin)
    cell.margin_top = Inches(0.01)
    cell.margin_bottom = Inches(0.01)
    tf = cell.text_frame
    tf.word_wrap = True
    _set_run(tf.paragraphs[0], '' if text is None else str(text), size=size, bold=bold, color=color, align=align)


def _fit_widths(table, total, weights):
    scale = sum(weights) or 1
    widths = [int(total * weight / scale) for weight in weights]
    widths[-1] = int(total) - sum(widths[:-1])
    for index, width in enumerate(widths):
        table.columns[index].width = width


def _is_total_label(value) -> bool:
    text = str(value).replace(' ', '')
    return text in ('合計', '總計') or text.endswith('小計')


def _add_table(
    slide, matrix, left, top, width, height, *,
    font=10, name_cols=1, highlight_cols=(), section_labels=('住宅', '事務所'),
    name_weight=2.4,
):
    rows_n = len(matrix)
    cols_n = len(matrix[0])
    shape = slide.shapes.add_table(rows_n, cols_n, left, top, width, height)
    table = shape.table
    weights = [name_weight if i < name_cols else 1 for i in range(cols_n)]
    _fit_widths(table, width, weights)
    highlight = set(highlight_cols)
    for i, row in enumerate(matrix):
        is_section = (
            i > 0
            and row[0] in section_labels
            and all(str(value) == '' for value in row[1:])
        )
        is_header = i == 0 or (i > 0 and list(row[1:]) == list(matrix[0][1:]) and not is_section)
        is_total = (not is_header and not is_section) and _is_total_label(row[0])
        for j, value in enumerate(row):
            marked = j in highlight
            if is_header:
                fill = WEEK_HEAD if marked else NAVY
                color = WHITE
            elif is_section:
                fill = SECTION
                color = NAVY
            elif is_total and marked:
                fill = WEEK_TOTAL
                color = INK
            elif is_total:
                fill = TOTAL
                color = INK
            elif marked:
                fill = WEEK
                color = INK
            else:
                fill = ZEBRA if i % 2 == 0 else WHITE
                color = INK
            align = PP_ALIGN.LEFT if j < name_cols and not is_header else PP_ALIGN.CENTER
            _write_cell(
                table.cell(i, j), value,
                size=font, bold=is_header or is_total or is_section,
                color=color, fill=fill, align=align,
            )
    return table


def _metric_text(bucket, key: str) -> str:
    if key.endswith('%'):
        return fmt_pct(bucket.get(key))
    return fmt_num(bucket.get(key))


def _daily_content(pack, group_header: str, name_header: str):
    bands = [
        {'text': group_header, 'span': 1},
        {'text': name_header, 'span': 1},
        {'text': '前期累計', 'span': 4},
    ]
    sub = ['', '', '來人', '來電', '回訪', '成交']
    for day in pack['days']:
        bands.append({'text': f"{day['label']} {day['weekday']}".strip(), 'span': 4})
        sub.extend(('來人', '來電', '回訪', '成交'))
    bands.append({'text': '本週合計', 'span': 6, 'highlight': True})
    sub.extend(('來人', '%', '來電', '回訪', '成交', '%'))
    bands.append({'text': '目前累計', 'span': 6})
    sub.extend(('來人', '%', '來電', '回訪', '成交', '%'))
    body = []
    previous = None
    for row in pack['rows']:
        group = row['group']
        shown = '' if group == previous else group
        previous = group
        line = [shown, row['name']]
        line.extend(_metric_text(row['prior'], key) for key in PRIOR_KEYS)
        for day in row['days']:
            line.extend(_metric_text(day, key) for key in PRIOR_KEYS)
        line.extend(_metric_text(row['week'], key) for key in WEEK_KEYS)
        line.extend(_metric_text(row['now'], key) for key in WEEK_KEYS)
        body.append(line)
    return bands, sub, body


def _add_grid(slide, bands, sub, body, left, top, width, height, font=6):
    cols_n = sum(band['span'] for band in bands)
    rows_n = 2 + len(body)
    shape = slide.shapes.add_table(rows_n, cols_n, left, top, width, height)
    table = shape.table
    weights = []
    highlight = set()
    cursor = 0
    for band in bands:
        for offset in range(band['span']):
            if cursor + offset < 2:
                weights.append(2.3 if cursor + offset == 1 else 1.7)
            else:
                weights.append(1)
            if band.get('highlight'):
                highlight.add(cursor + offset)
        cursor += band['span']
    _fit_widths(table, width, weights)
    cursor = 0
    for band in bands:
        origin = table.cell(0, cursor)
        if band['span'] > 1:
            origin.merge(table.cell(0, cursor + band['span'] - 1))
        fill = WEEK_HEAD if band.get('highlight') else NAVY
        _write_cell(origin, band['text'], size=font, bold=True, color=WHITE, fill=fill, margin=0.01)
        if band['span'] == 1 and not sub[cursor]:
            origin.merge(table.cell(1, cursor))
        else:
            for offset in range(band['span']):
                _write_cell(
                    table.cell(1, cursor + offset), sub[cursor + offset],
                    size=font, bold=True, color=WHITE, fill=fill, margin=0.01,
                )
        cursor += band['span']
    for i, row in enumerate(body):
        is_total = _is_total_label(row[1] or row[0])
        for j, value in enumerate(row):
            marked = j in highlight
            if is_total and marked:
                fill = WEEK_TOTAL
            elif is_total:
                fill = TOTAL
            elif marked:
                fill = WEEK
            else:
                fill = ZEBRA if i % 2 == 0 else WHITE
            align = PP_ALIGN.LEFT if j < 2 else PP_ALIGN.CENTER
            _write_cell(
                table.cell(i + 2, j), value,
                size=font, bold=is_total, color=INK, fill=fill, align=align, margin=0.01,
            )
    header_h = Inches(0.22)
    body_h = int((int(height) - int(header_h) * 2) / max(len(body), 1))
    table.rows[0].height = header_h
    table.rows[1].height = header_h
    for index in range(len(body)):
        table.rows[index + 2].height = Emu(max(body_h, int(Inches(0.16))))
    return table


def _pie(slide, rows, left, top, width, height, *, show_category=False):
    items = [row for row in rows if row['name'] != '合計' and (row['deals'] or 0) > 0]
    if not items:
        box = slide.shapes.add_textbox(left, top, width, height)
        _set_run(box.text_frame.paragraphs[0], '目前累計成交為 0', size=14, color=MUTED)
        return
    data = CategoryChartData()
    data.categories = [row['name'] for row in items]
    data.add_series('成交組數', tuple(row['deals'] for row in items))
    chart = slide.shapes.add_chart(XL_CHART_TYPE.PIE, left, top, width, height, data).chart
    chart.has_legend = True
    chart.legend.position = XL_LEGEND_POSITION.RIGHT
    chart.legend.include_in_layout = False
    chart.legend.font.size = Pt(11)
    chart.legend.font.name = '微軟正黑體'
    plot = chart.plots[0]
    plot.has_data_labels = True
    labels = plot.data_labels
    labels.show_percentage = True
    labels.show_value = False
    labels.show_category_name = show_category
    labels.font.size = Pt(11)
    labels.font.name = '微軟正黑體'
    labels.font.color.rgb = INK
    series = chart.series[0]
    for index, point in enumerate(series.points):
        point.format.fill.solid()
        point.format.fill.fore_color.rgb = PIE_COLORS[index % len(PIE_COLORS)]


def _deal_matrix(rows, count_header='組數'):
    body = [row for row in rows if row['name'] != '合計']
    total = next((row['deals'] for row in rows if row['name'] == '合計'), None)
    if total in (None, 0):
        total = sum(row['deals'] or 0 for row in body) or 0
    matrix = [['項目', count_header, '比例']]
    for row in body:
        pct = (row['deals'] or 0) / total if total else 0
        matrix.append([row['name'], fmt_num(row['deals']), fmt_pct(pct)])
    matrix.append(['合計', fmt_num(total), '100%' if total else ''])
    return matrix


def _unit_matrix(pack):
    kind = pack['kind']
    unit_h = '已簽約戶數' if kind == '簽約' else '已售戶數'
    amount_h = '已簽約金額' if kind == '簽約' else '已售金額'
    ping_h = '已簽約坪數' if kind == '簽約' else '已售坪數'
    header = ['房型', unit_h, '戶數比', '總戶數', amount_h, ping_h, '坪數比', '總銷坪']
    matrix = [header]
    section = '住宅'
    opened = False
    for row in pack['rows']:
        name = row['name']
        if name not in ('車位', '總計'):
            if not opened:
                matrix.append([section] + [''] * (len(header) - 1))
                opened = True
        matrix.append([
            name,
            fmt_num(row['units']),
            fmt_pct(row['ratio']) if _num(row['ratio']) is not None else '',
            fmt_num(row['total']),
            fmt_num(row['amount']),
            fmt_ping(row['ping']) if _num(row['ping']) is not None else '',
            fmt_pct(row['ping_ratio']) if _num(row['ping_ratio']) is not None else '',
            fmt_ping(row['plan_ping']) if _num(row['plan_ping']) is not None else '',
        ])
        if name == '合計':
            opened = False
            section = '事務所'
    return matrix


def _channel_matrix(lines, name_header: str):
    matrix = [[name_header, '戶數', '新潤', '得意佳', '總計', '比例']]
    for line in lines:
        supply = line['supply']
        total = (line['xinrun'] or 0) + (line['dejia'] or 0)
        matrix.append([
            line['name'],
            '' if supply is None else fmt_num(supply),
            fmt_num(line['xinrun']),
            fmt_num(line['dejia']),
            fmt_num(total),
            fmt_ratio(total, supply) if supply else '',
        ])
    return matrix


def _source_matrix(pack):
    header = ['名單來源', '前期累計']
    header.extend(f"{day['label']} {day['weekday']}".strip() for day in pack['days'])
    header.extend(('本週合計', '目前累計'))
    matrix = [header]
    for row in pack['rows']:
        matrix.append([
            row['name'],
            fmt_num(row['prior']),
            *[fmt_num(value) for value in row['days']],
            fmt_num(row['week']),
            fmt_num(row['now']),
        ])
    return matrix


def _month_summary_matrix(months):
    header = ['']
    for month in months:
        header.extend((f"{month['label']}成交", f"{month['label']}簽約"))
    units = ['戶數']
    parks = ['車位']
    money = ['金額(萬)']
    for month in months:
        units.extend((fmt_num(month.get('deal_units')), fmt_num(month.get('sign_units'))))
        parks.extend((fmt_num(month.get('deal_parks')), fmt_num(month.get('sign_parks'))))
        money.extend((fmt_num(month.get('deal_money')), fmt_num(month.get('sign_money'))))
    return [header, units, parks, money]


def _month_lookup(month):
    office = {}
    resid = {}
    office_sub = ('', '')
    resid_sub = ('', '')
    for row in month['rows']:
        if row['office'] == '小計':
            office_sub = (fmt_num(row['office_deal']), fmt_num(row['office_sign']))
        elif row['office']:
            office[row['office']] = (fmt_num(row['office_deal']), fmt_num(row['office_sign']))
        if row['resid'] == '小計':
            resid_sub = (fmt_num(row['resid_deal']), fmt_num(row['resid_sign']))
        elif row['resid']:
            resid[row['resid']] = (fmt_num(row['resid_deal']), fmt_num(row['resid_sign']))
    return office, resid, office_sub, resid_sub


def _month_detail_matrix(months):
    header = ['房型']
    for month in months:
        header.extend((f"{month['label']}成交", f"{month['label']}簽約"))
    looked = [_month_lookup(month) for month in months]
    matrix = [header]
    for name in MONTH_DETAIL_ORDER:
        line = [name]
        for office, resid, office_sub, resid_sub in looked:
            if name == '事務所小計':
                pair = office_sub
            elif name == '住宅小計':
                pair = resid_sub
            elif name.startswith('住宅'):
                pair = resid.get(name, ('', ''))
            else:
                pair = office.get(name, ('', ''))
            line.extend(pair)
        if any(cell != '' for cell in line[1:]):
            matrix.append(line)
    return matrix


def _week_text(customer: dict, fallback: str) -> str:
    if customer.get('week_no') and customer.get('start') and customer.get('end'):
        return f"第{zh_num(customer['week_no'])}週　{customer['start']}–{customer['end']}"
    if customer.get('start') and customer.get('end'):
        return f"{customer['start']}–{customer['end']}"
    return fallback or ''


def _deal_slide(prs, title, subtitle, rows, *, count_header='組數', show_category=False):
    slide = _blank(prs)
    _title(slide, title, subtitle)
    _add_table(
        slide, _deal_matrix(rows, count_header),
        Inches(0.35), Inches(1.0), Inches(5.4), Inches(5.9),
        font=13, name_cols=1, name_weight=2.2,
    )
    _pie(slide, rows, Inches(5.9), Inches(1.05), Inches(7.0), Inches(5.8), show_category=show_category)


def build_xinrun_pptx(customer_raw: bytes, line_raw: bytes, *, week_label: str = '') -> bytes:
    customer = parse_customer_book(customer_raw)
    line = parse_line_book(line_raw)
    subtitle = _week_text(customer, week_label)
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    prs.core_properties.title = '新潤世界都心週報'

    slide = _blank(prs)
    _title(slide, '來人區域分析', subtitle)
    bands, sub, body = _daily_content(customer['regions'], '縣市', '區域')
    _add_grid(slide, bands, sub, body, Inches(0.18), Inches(0.9), Inches(12.98), Inches(6.4), font=6)

    slide = _blank(prs)
    _title(slide, '來人媒體分析', subtitle)
    bands, sub, body = _daily_content(customer['media'], '分類', '媒體')
    _add_grid(slide, bands, sub, body, Inches(0.18), Inches(0.9), Inches(12.98), Inches(6.4), font=6)

    sources = customer['sources']
    slide = _blank(prs)
    _title(slide, '客戶狀況分析', subtitle)
    source_matrix = _source_matrix(sources)
    week_col = 2 + len(sources['days'])
    _add_table(
        slide, source_matrix,
        Inches(0.4), Inches(1.05), Inches(12.5), Inches(5.6),
        font=12, name_cols=1, highlight_cols=(week_col,), name_weight=2.6,
    )

    _deal_slide(prs, '累計客戶成交用途分析', subtitle, customer['purposes'], show_category=True)
    _deal_slide(prs, '累計成交職業分析', subtitle, customer['occupations'])
    _deal_slide(prs, '累計成交年齡分析', subtitle, customer['ages'], show_category=True)

    slide = _blank(prs)
    _title(slide, '房型分析－簽約', subtitle)
    _add_table(
        slide, _unit_matrix(line['sign_units']),
        Inches(0.28), Inches(0.95), Inches(12.75), Inches(6.2),
        font=11, name_cols=1, name_weight=2.8,
    )

    months = line['months']['months']
    total = line['months'].get('total') or {}
    slide = _blank(prs)
    _title(slide, '成交簽約戶數分析', subtitle)
    _add_table(
        slide, _month_summary_matrix(months),
        Inches(0.35), Inches(0.95), Inches(12.6), Inches(1.45),
        font=12, name_cols=1, name_weight=1.4,
    )
    _add_table(
        slide, _month_detail_matrix(months),
        Inches(0.35), Inches(2.55), Inches(12.6), Inches(4.15),
        font=11, name_cols=1, name_weight=2.6,
    )
    if total:
        note = slide.shapes.add_textbox(Inches(0.4), Inches(6.85), Inches(12.4), Inches(0.38))
        _set_run(
            note.text_frame.paragraphs[0],
            (
                f"累計成交　事務所 {fmt_num(total.get('office_deal'))} 戶、住宅 {fmt_num(total.get('res_deal'))} 戶"
                f"　　累計簽約　事務所 {fmt_num(total.get('office_sign'))} 戶、住宅 {fmt_num(total.get('res_sign'))} 戶"
            ),
            size=13, bold=True, color=NAVY,
        )

    channels = line['channels']
    slide = _blank(prs)
    _title(slide, '住家、事務所、店面銷售統計', f'{subtitle}　業主自售計入新潤，代銷計入得意佳')
    captions = (
        (0.95, '銷售・房型'),
        (0.95, '銷售・棟別'),
        (4.15, '簽約・房型'),
        (4.15, '簽約・棟別'),
    )
    tables = (
        (channels['deal']['products'], '房型', 0.3, 1.28),
        (channels['deal']['buildings'], '棟別', 6.85, 1.28),
        (channels['sign']['products'], '房型', 0.3, 4.48),
        (channels['sign']['buildings'], '棟別', 6.85, 4.48),
    )
    for (y, caption), (lines, header, x, table_y) in zip(captions, tables):
        box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(6.1), Inches(0.28))
        _set_run(box.text_frame.paragraphs[0], caption, size=14, bold=True, color=NAVY)
        _add_table(
            slide, _channel_matrix(lines, header),
            Inches(x), Inches(table_y), Inches(6.15), Inches(2.55),
            font=11, name_cols=1, name_weight=2.5,
        )

    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()
