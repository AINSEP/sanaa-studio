"""Write a tiny two-slide PowerPoint fixture from synthetic content."""
from sys import argv
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
CT = "http://schemas.openxmlformats.org/package/2006/content-types"
NS = (
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    f'xmlns:r="{OFFICE}"'
)
GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
COLORS = (
    ("dk1", "172E38"), ("lt1", "FFFFFF"), ("dk2", "203A43"), ("lt2", "F4EFE0"),
    ("accent1", "176D78"), ("accent2", "D88A33"), ("accent3", "5D8A4C"),
    ("accent4", "675C80"), ("accent5", "31455C"), ("accent6", "B15852"),
    ("hlink", "176D78"), ("folHlink", "675C80"),
)


def relationships(*targets):
    items = "".join(
        f'<Relationship Id="rId{index}" Type="{OFFICE}/{kind}" Target="{target}"/>'
        for index, (kind, target) in enumerate(targets, 1)
    )
    return f'<Relationships xmlns="{PKG}">{items}</Relationships>'


def shape(index, text, top, size, color):
    return (
        f'<p:sp><p:nvSpPr><p:cNvPr id="{index}" name="Text {index}"/>'
        '<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'
        f'<p:spPr><a:xfrm><a:off x="914400" y="{top}"/><a:ext cx="10058400" cy="1097280"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
        '<p:txBody><a:bodyPr/><a:lstStyle/><a:p>'
        f'<a:r><a:rPr lang="en-US" sz="{size}"><a:solidFill><a:srgbClr val="{color}"/></a:solidFill></a:rPr>'
        f'<a:t>{escape(text)}</a:t></a:r></a:p></p:txBody></p:sp>'
    )


def slide(title, text, background):
    content = shape(2, title, 1463040, 5400, "172E38") + shape(3, text, 3108960, 2400, "203A43")
    bg = f'<p:bg><p:bgPr><a:solidFill><a:srgbClr val="{background}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'
    return f'<p:sld {NS}><p:cSld>{bg}<p:spTree>{GROUP}{content}</p:spTree></p:cSld></p:sld>'


def theme():
    palette = "".join(f'<a:{key}><a:srgbClr val="{value}"/></a:{key}>' for key, value in COLORS)
    font = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>'
    fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    line = f'<a:ln w="12700">{fill}</a:ln>'
    effect = '<a:effectStyle><a:effectLst/></a:effectStyle>'
    return (
        '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Trail">'
        f'<a:themeElements><a:clrScheme name="Trail">{palette}</a:clrScheme>'
        f'<a:fontScheme name="Trail"><a:majorFont>{font}</a:majorFont><a:minorFont>{font}</a:minorFont></a:fontScheme>'
        f'<a:fmtScheme name="Trail"><a:fillStyleLst>{fill * 3}</a:fillStyleLst><a:lnStyleLst>{line * 3}</a:lnStyleLst>'
        f'<a:effectStyleLst>{effect * 3}</a:effectStyleLst><a:bgFillStyleLst>{fill * 3}</a:bgFillStyleLst>'
        '</a:fmtScheme></a:themeElements></a:theme>'
    )


def content_types(parts):
    overrides = "".join(f'<Override PartName="/{path}" ContentType="{mime}"/>' for path, mime in parts.items())
    return (
        f'<Types xmlns="{CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        f'<Default Extension="xml" ContentType="application/xml"/>{overrides}</Types>'
    )


def write_deck(output):
    slides = [("Trail Notes", "Meet at the north gate", "DCEEEF"), ("Pack List", "Water and a map", "FAE9D0")]
    master = "slideMasters/slideMaster1.xml"
    layout = "slideLayouts/slideLayout1.xml"
    theme_path = "theme/theme1.xml"
    presentation = (
        f'<p:presentation {NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
        '<p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst>'
        '<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'
    )
    colors = ('bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" '
              'accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"')
    master_xml = (
        f'<p:sldMaster {NS}><p:cSld><p:spTree>{GROUP}</p:spTree></p:cSld><p:clrMap {colors}/>'
        '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'
    )
    layout_xml = f'<p:sldLayout {NS} type="blank"><p:cSld name="Blank"><p:spTree>{GROUP}</p:spTree></p:cSld></p:sldLayout>'
    parts = {
        "presentation.xml": ("presentation.main", presentation),
        master: ("slideMaster", master_xml),
        layout: ("slideLayout", layout_xml),
        **{f"slides/slide{i}.xml": ("slide", slide(*data)) for i, data in enumerate(slides, 1)},
    }
    with ZipFile(output, "w", ZIP_DEFLATED) as deck:
        kind = "application/vnd.openxmlformats-officedocument.presentationml."
        overrides = {f"ppt/{file}": f"{kind}{mime}+xml" for file, (mime, _) in parts.items()}
        overrides[f"ppt/{theme_path}"] = "application/vnd.openxmlformats-officedocument.theme+xml"
        deck.writestr("[Content_Types].xml", content_types(overrides))
        deck.writestr("_rels/.rels", relationships(("officeDocument", "ppt/presentation.xml")))
        deck.writestr("ppt/_rels/presentation.xml.rels", relationships(
            ("slideMaster", master), ("slide", "slides/slide1.xml"), ("slide", "slides/slide2.xml")
        ))
        deck.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", relationships(
            ("slideLayout", "../" + layout), ("theme", "../" + theme_path)
        ))
        deck.writestr("ppt/slideLayouts/_rels/slideLayout1.xml.rels", relationships(("slideMaster", "../" + master)))
        for index in range(1, 3):
            deck.writestr(f"ppt/slides/_rels/slide{index}.xml.rels", relationships(("slideLayout", "../" + layout)))
        for path, (_, xml) in parts.items():
            deck.writestr(f"ppt/{path}", xml)
        deck.writestr(f"ppt/{theme_path}", theme())


if __name__ == "__main__":
    write_deck(argv[1])
