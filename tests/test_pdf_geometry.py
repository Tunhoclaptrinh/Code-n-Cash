"""PDF text recognition remains accurate with split fallback-font glyphs."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
import xml.etree.ElementTree as ET

spec = importlib.util.spec_from_file_location('pdf_geometry', Path(__file__).resolve().parents[1] / 'apps/engine/pdf_geometry.py')
pdf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pdf)


def line(tokens, y=100):
    node = ET.Element('{urn:test}line', xMin='100', yMin=str(y), xMax='350', yMax=str(y + 12))
    for text, left, right in tokens:
        ET.SubElement(node, '{urn:test}word', xMin=str(left), xMax=str(right)).text = text
    return node


class PdfGeometryTests(unittest.TestCase):
    def test_joins_adjacent_glyphs_but_preserves_word_spaces(self):
        node = line([('V', 100, 108), ('Ị', 107.96, 112), ('TRÍ', 115, 130), ('KÝ', 133, 145), ('01', 148, 158)])
        self.assertEqual(pdf.line_text(node), 'VỊ TRÍ KÝ 01')
        self.assertEqual(pdf.line_text(line([('Hợp', 100, 115), ('đồng', 118, 135)])), 'Hợp đồng')

    def test_actual_positions_and_signer_survive_split_vietnamese_glyphs(self):
        root = ET.Element('html')
        page = ET.SubElement(root, '{urn:test}page', width='595', height='842')
        page.append(line([('Đ', 100, 108), ('Ạ', 108.1, 116), ('I', 116.1, 120), ('DIỆN', 123, 150), ('BÊN', 153, 173), ('MUA', 176, 196)]))
        page.append(line([('(Ký)', 100, 130)], 120))
        page.append(line([('V', 100, 108), ('Ị', 107.96, 112), ('TRÍ', 115, 130), ('KÝ', 133, 145), ('01', 148, 158)], 150))
        page.append(line([('Nguyễn', 100, 140), ('Văn', 143, 160), ('An', 163, 177)], 180))
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'page.xhtml'
            ET.ElementTree(root).write(source, encoding='utf-8')
            pages = pdf.geometry(source)
        anchor = pages[0]['anchors'][0]
        self.assertEqual(anchor['stepNo'], 1)
        self.assertEqual(anchor['signerName'], 'Nguyễn Văn An')
        self.assertEqual(anchor['party'], 'BUYER')
        self.assertAlmostEqual(anchor['x'], 100 * 520 / 595)
