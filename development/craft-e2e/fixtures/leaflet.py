"""Write an empty two-page A5 layout as a small IDML package: the blank template a print shop would hand out."""
from sys import argv
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

PACKAGING = "http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
WIDTH, HEIGHT = 419.527559055, 595.275590551


def page(identity, name):
    return (
        f'<Page Self="{identity}" Name="{name}" GeometricBounds="0 0 {HEIGHT} {WIDTH}" '
        f'ItemTransform="1 0 0 1 {-WIDTH / 2} {-HEIGHT / 2}">'
        '<MarginPreference ColumnCount="1" ColumnGutter="12" Top="36" Bottom="36" Left="36" Right="36"/></Page>'
    )


def spread(identity, inner, kind="Spread"):
    return (
        f'{HEAD}<idPkg:{kind} xmlns:idPkg="{PACKAGING}" DOMVersion="16.0">'
        f'<{kind} Self="{identity}" PageCount="1" ItemTransform="1 0 0 1 0 0">{inner}</{kind}></idPkg:{kind}>'
    )


def designmap():
    return (
        f'{HEAD}<?aid style="50" type="document" readerVersion="6.0" featureSet="257" product="16.0(1)" ?>\n'
        f'<Document xmlns:idPkg="{PACKAGING}" DOMVersion="16.0" Self="d">'
        '<Layer Self="u1" Name="Layer 1" Visible="true" Locked="false" Printable="true"/>'
        '<idPkg:Spread src="Spreads/Spread_u7.xml"/><idPkg:Spread src="Spreads/Spread_u8.xml"/></Document>'
    )


def stored(name, method):
    info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    info.compress_type = method
    return info


with ZipFile(argv[1], "w") as package:
    package.writestr(stored("mimetype", ZIP_STORED), "application/vnd.adobe.indesign-idml-package")
    package.writestr(stored("designmap.xml", ZIP_DEFLATED), designmap())
    for identity, leaf, number in (("u7", "u4", "1"), ("u8", "u5", "2")):
        package.writestr(stored(f"Spreads/Spread_{identity}.xml", ZIP_DEFLATED), spread(identity, page(leaf, number)))
