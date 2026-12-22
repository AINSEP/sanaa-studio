"""Write a one-page A5 PDF: a title, a few lines of text and a coloured shape."""
from sys import argv

LINES = ("Morning walk along the river.", "Two herons, one very patient.", "Bring the green notebook next time.")


def text(size, x, y, value):
    return f"BT /F1 {size} Tf {x} {y} Td ({value}) Tj ET\n"


content = "0.13 0.22 0.28 rg\n" + text(30, 48, 520, "FIELD NOTES")
content += "".join(text(13, 48, 480 - 24 * row, line) for row, line in enumerate(LINES))
content += "0.85 0.45 0.15 rg 90 120 m 210 340 l 330 120 l h f\n"
objects = (
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 595] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    f"<< /Length {len(content)} >>\nstream\n{content}endstream",
)
data = "%PDF-1.4\n"
offsets = []
for number, body in enumerate(objects, 1):
    offsets.append(len(data))
    data += f"{number} 0 obj\n{body}\nendobj\n"
table = "".join(f"{offset:010} 00000 n \n" for offset in offsets)
data += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n{table}"
data += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{data.index('xref' + chr(10) + '0 ')}\n%%EOF\n"
with open(argv[1], "wb") as file:
    file.write(data.encode("ascii"))
