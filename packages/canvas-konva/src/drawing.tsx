import { useEffect, useState } from 'react';
import type Konva from 'konva';
import { Ellipse, Group, Image, Path, Rect, Text } from 'react-konva';
import { defaultTextFamilies, defaultTextFont, textLayout, textLineHeight, wrapText, type TextOutline } from '@sanaa/contracts';
import type { CanvasLayerView } from '@sanaa/canvas/engine';

type Box = { x: number; y: number; width: number; height: number };
function Photo({ url, label, box }: { url?: string; label: string; box: Box }) {
  const [image, setImage] = useState<HTMLImageElement>();
  const [failed, markFailed] = useState(false);
  useEffect(() => {
    if (!url) return;
    const image = new window.Image();
    image.onload = () => setImage(image);
    image.onerror = () => markFailed(true);
    image.src = url;
    return () => { image.onload = null; image.onerror = null; };
  }, [url]);
  if (image) return <Image image={image} {...box}/>;
  return <Group>
    <Rect {...box} fill={failed || !url ? '#fbe6e4' : '#e2e0e7'}/>
    {(failed || !url) && <Text {...box} align="center" verticalAlign="middle" text={label} fill="#862d38"
      padding={3} fontSize={Math.min(28, Math.max(8, box.width / 9))}/>}
  </Group>;
}

export function Drawing({ view, assetUrl, outline, missing, missingLabel = 'Missing media', editing }: {
  view: CanvasLayerView; assetUrl(id: string): string; outline?: TextOutline | null; missing?: boolean; missingLabel?: string; editing?: boolean;
}) {
  const { width, height, layer: { content } } = view;
  const x = -width / 2, y = -height / 2;
  const box = { x, y, width, height };
  switch (content.kind) {
    case 'image': {
      // Keyed by address: a new one must not inherit the loaded picture or failure of the last one.
      const url = missing ? undefined : assetUrl(content.assetId);
      return <Photo key={url ?? 'missing'} url={url} box={box} label={missingLabel}/>;
    }
    case 'text': return editing ? null : <Typography {...box} text={content.text} color={content.color} fontSize={content.fontSize} outline={outline}/>;
    case 'path': return <VectorDrawing box={box} content={content}/>;
    case 'shape': return <ShapeDrawing box={box} content={content}/>;
    case 'group': return <Rect {...box} fill="transparent"/>;
  }
}

type Kind<K extends string> = Extract<CanvasLayerView['layer']['content'], { kind: K }>;
function VectorDrawing({ box, content }: { box: Box; content: Kind<'path'> }) {
  const { viewBox, d, fill, stroke, strokeWidth } = content;
  return <Group x={box.x} y={box.y} scaleX={box.width / viewBox.width} scaleY={box.height / viewBox.height}>
    <Rect width={viewBox.width} height={viewBox.height} fill="transparent"/>
    <Path x={-viewBox.x} y={-viewBox.y} data={d} fill={fill ?? undefined}
      stroke={stroke} strokeWidth={strokeWidth ?? 1} lineJoin="round" lineCap="round"/>
  </Group>;
}

function ShapeDrawing({ box, content }: { box: Box; content: Kind<'shape'> }) {
  return content.shape === 'ellipse' ? <Ellipse radiusX={-box.x} radiusY={-box.y} fill={content.color}/>
    : <Rect {...box} fill={content.color}/>;
}

/** Paints Konva's text as the export draws it. */
export function paintDefaultType(context: Konva.Context, shape: Konva.Shape) {
  const text = shape as Konva.Text, size = text.fontSize();
  // Konva centres each line box on metrics that the browser rounds to whole pixels; the export puts the baseline one font size down.
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = text.measureSize('M');
  context.translate(0, size - (ascent - descent + textLineHeight * size) / 2);
  // Left to itself a canvas skips the kerning next to a space, which the export applies.
  context.setAttr('fontKerning', 'normal');
  text._sceneFunc(context);
}

/** Text is painted on a canvas, so it is drawn again once the default typeface has loaded. */
function useDefaultTypeface(text: string) {
  const [loadedFor, setLoadedFor] = useState<string>();
  useEffect(() => {
    let active = true;
    // The space asks for the file that holds the typeface's line measurements, whatever script the text is in.
    void document.fonts.load(`16px ${defaultTextFont.family}`, ' ' + text)
      // A typeface that cannot be loaded leaves the text in the sans-serif it is already drawn in.
      .then(faces => { if (active && faces.length) setLoadedFor(text); }, () => undefined);
    return () => { active = false; };
  }, [text]);
  return loadedFor === text;
}

function Typography({ text, color, fontSize, outline, ...box }: {
  x: number; y: number; width: number; height: number; text: string; color: string; fontSize?: number; outline?: TextOutline | null;
}) {
  const { size, width } = textLayout(box, fontSize);
  const typeface = useDefaultTypeface(text);
  const path = typeof outline === 'string' ? outline : outline?.path;
  // What the default typeface sets here: all of it without an outline, else the lines the outline left as text.
  const set = outline == null ? [{ row: 0, text: wrapText(text, width).join('\n') }] : typeof outline === 'string' ? [] : outline.lines;
  return <Group>
    <Rect {...box} fill="transparent"/>
    {path !== undefined && <Path x={box.x} y={box.y + size} scaleX={size} scaleY={size} data={path} fill={color}/>}
    {/* The lines are already broken, the same way as in the export, so Konva gets no width to wrap at. */}
    {set.map(line => <Text key={line.row} x={box.x} y={box.y + line.row * textLineHeight * size} text={line.text} fontSize={size}
      lineHeight={textLineHeight} fontFamily={typeface ? defaultTextFamilies : 'sans-serif'}
      sceneFunc={typeface ? paintDefaultType : undefined} fill={color}/>)}
  </Group>;
}
