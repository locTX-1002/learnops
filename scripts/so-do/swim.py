"""Dựng swimlane (PNG) từ mô tả bố cục theo hàng. Công cụ của Lộc, chép từ bộ Ky_5 để repo tự chạy được."""
import math
from xml.sax.saxutils import quoteattr

from PIL import Image, ImageDraw, ImageFont

SC = 2
FONT = 'C:/Windows/Fonts/arial.ttf'
FONTB = 'C:/Windows/Fonts/arialbd.ttf'
LINE = '#4E6A88'
STYLE = {  # fill, stroke, dashed, shape
    'start': ('#EAF1FA', '#4E6A88', False, 'round'),
    'proc': ('#FFFFFF', '#4E6A88', False, 'rect'),
    'leaf': ('#F7F9FC', '#7A8FA6', False, 'rect'),
    'dec': ('#FFF1CC', '#B08A1E', False, 'diamond'),
    'end': ('#DCEFD5', '#4F8A3C', False, 'round'),
    'fail': ('#FBE0D6', '#B5543A', False, 'round'),
    'yellow': ('#FFF4B8', '#C9A227', True, 'rect'),
    'grey': ('#F1F1F1', '#9A9A9A', False, 'rect'),
    'ref': ('#E4E7EB', '#3D4B5C', False, 'rectbold'),
}
HEADER = 44
TOP = 70
GAP = 44
PAD = 14


def f(sz, bold=False):
    return ImageFont.truetype(FONTB if bold else FONT, sz * SC)


_m = ImageDraw.Draw(Image.new('RGB', (10, 10)))


def tsize(text, sz=12, bold=False):
    fo = f(sz, bold)
    lines = text.split('\n')
    w = max(_m.textlength(l, font=fo) for l in lines) / SC
    return w, len(lines) * sz * 1.3


class Diagram:
    def __init__(self, title, lanes, footer=''):
        self.title, self.lanes, self.footer = title, lanes, footer  # lanes: [(name, width)]
        self.rows = []  # list of list of node dict
        self.edges = []
        self.byid = {}

    def row(self, *nodes):
        self.rows.append(list(nodes))
        for n in nodes:
            self.byid[n['id']] = n

    def edge(self, src, sp, dst, dp, label='', dashed=False, midy='src', midx=None, lbelow=False):
        self.edges.append(dict(src=src, sp=sp, dst=dst, dp=dp, label=label, dashed=dashed, midy=midy, midx=midx, lbelow=lbelow))

    # ---------- hình học
    def layout(self):
        self.lx = [PAD]
        for _, w in self.lanes:
            self.lx.append(self.lx[-1] + w)
        self.W = self.lx[-1] + PAD
        y = TOP + HEADER + 24
        self.rowy = []
        for nodes in self.rows:
            hmax = 0
            for n in nodes:
                tw, th = tsize(n['text'])
                lw = self.lanes[n['lane']][1]
                if n['kind'] == 'dec':
                    n['w'] = n.get('w') or min(lw - 24, tw * 1.45 + 46)
                    n['h'] = th * 1.75 + 30
                else:
                    n['w'] = n.get('w') or min(lw - 30, max(tw + 28, 120))
                    n['h'] = th + 22
                hmax = max(hmax, n['h'])
            cy = y + hmax / 2
            for n in nodes:
                x0 = self.lx[n['lane']]
                lw = self.lanes[n['lane']][1]
                cx = x0 + lw * n.get('fx', 0.5)
                n['x'], n['y'] = cx - n['w'] / 2, cy - n['h'] / 2
                n['cx'], n['cy'] = cx, cy
            self.rowy.append((y, y + hmax))
            y += hmax + GAP
        self.H = y + 40

    def port(self, n, p):
        side, fr = (p, None) if isinstance(p, str) else p
        if side == 'b':
            return (n['x'] + n['w'] * (fr if fr is not None else .5), n['y'] + n['h'])
        if side == 't':
            return (n['x'] + n['w'] * (fr if fr is not None else .5), n['y'])
        if side == 'r':
            return (n['x'] + n['w'], n['y'] + n['h'] * (fr if fr is not None else .5))
        return (n['x'], n['y'] + n['h'] * (fr if fr is not None else .5))

    def route(self, e):
        a, b = self.byid[e['src']], self.byid[e['dst']]
        S, E = self.port(a, e['sp']), self.port(b, e['dp'])
        s, d = (e['sp'] if isinstance(e['sp'], str) else e['sp'][0]), (e['dp'] if isinstance(e['dp'], str) else e['dp'][0])
        if s == 'b' and d == 't':
            if abs(S[0] - E[0]) < 1:
                return [S, E]
            my = S[1] + GAP / 2 if e['midy'] == 'src' else E[1] - GAP / 2
            return [S, (S[0], my), (E[0], my), E]
        if s == 'b' and d in 'lr':
            return [S, (S[0], E[1]), E]
        if s in 'lr' and d == 't':
            return [S, (E[0], S[1]), E]
        if s in 'lr' and d in 'lr':
            if abs(S[1] - E[1]) < 1:
                return [S, E]
            mx = e['midx'] if e['midx'] is not None else (S[0] + E[0]) / 2
            return [S, (mx, S[1]), (mx, E[1]), E]
        return [S, E]

    # ---------- PNG
    def png(self, path):
        self.layout()
        im = Image.new('RGB', (int(self.W * SC), int(self.H * SC)), 'white')
        d = ImageDraw.Draw(im)
        Z = lambda v: v * SC
        d.text((Z(PAD), Z(20)), self.title, font=f(18, True), fill='#1B2A3A')
        for i, (name, w) in enumerate(self.lanes):
            x0, x1 = self.lx[i], self.lx[i + 1]
            d.rectangle([Z(x0), Z(TOP), Z(x1), Z(self.H - 30)], fill='#FAFBFD' if i % 2 == 0 else '#F2F5F9', outline='#B7C3D0', width=SC)
            d.rectangle([Z(x0), Z(TOP), Z(x1), Z(TOP + HEADER)], fill='#DCE5EF', outline='#B7C3D0', width=SC)
            self._text(d, (x0 + x1) / 2, TOP + HEADER / 2, name, 13, True)
        for e in self.edges:
            pts = self.route(e)
            self._poly(d, pts, e['dashed'])
            if e['label']:
                segs = list(zip(pts, pts[1:]))
                (p, q) = max(segs, key=lambda s: math.dist(*s))
                lx, ly = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
                if abs(p[1] - q[1]) < 1:
                    ly += 12 if e.get('lbelow') else -11
                else:
                    lx += 6
                tw, th = tsize(e['label'], 10)
                anchor_left = abs(p[1] - q[1]) >= 1
                cx = lx + tw / 2 if anchor_left else lx
                d.rectangle([Z(cx - tw / 2 - 3), Z(ly - th / 2 - 1), Z(cx + tw / 2 + 3), Z(ly + th / 2 + 1)], fill='white')
                self._text(d, cx, ly, e['label'], 10, False, '#33475B')
        for nodes in self.rows:
            for n in nodes:
                self._node(d, n)
        if self.footer:
            d.text((Z(PAD), Z(self.H - 24)), self.footer, font=f(12, True), fill='#1B2A3A')
        im.resize((int(self.W * 1.25), int(self.H * 1.25)), Image.LANCZOS).save(path)

    def _text(self, d, cx, cy, text, sz=12, bold=False, color='#1B1B1B'):
        fo = f(sz, bold)
        lines = text.split('\n')
        lh = sz * 1.3
        y = cy - lh * len(lines) / 2
        for l in lines:
            w = d.textlength(l, font=fo)
            d.text((cx * SC - w / 2, (y + (lh - sz) / 2 - 1) * SC), l, font=fo, fill=color)
            y += lh

    def _node(self, d, n):
        fill, stroke, dashed, shape = STYLE[n['kind']]
        x0, y0, x1, y1 = [v * SC for v in (n['x'], n['y'], n['x'] + n['w'], n['y'] + n['h'])]
        if shape == 'diamond':
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            pts = [(cx, y0), (x1, cy), (cx, y1), (x0, cy)]
            d.polygon(pts, fill=fill)
            d.line(pts + [pts[0]], fill=stroke, width=2 * SC)
        else:
            r = 16 * SC if shape == 'round' else 4 * SC
            d.rounded_rectangle([x0, y0, x1, y1], radius=r, fill=fill, outline=None if dashed else stroke,
                                width=(3 if shape == 'rectbold' else 2) * SC)
            if dashed:
                self._dashrect(d, x0, y0, x1, y1, stroke)
        self._text(d, n['cx'], n['cy'], n['text'], 12, False)

    def _dashrect(self, d, x0, y0, x1, y1, c):
        for a, b in [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))]:
            self._dash(d, a, b, c, 2 * SC)

    def _dash(self, d, a, b, c, w):
        L = math.dist(a, b)
        n = max(1, int(L / (8 * SC)))
        for i in range(0, n, 2):
            p = (a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
            q = (a[0] + (b[0] - a[0]) * min(i + 1, n) / n, a[1] + (b[1] - a[1]) * min(i + 1, n) / n)
            d.line([p, q], fill=c, width=w)

    def _poly(self, d, pts, dashed):
        P = [(x * SC, y * SC) for x, y in pts]
        for a, b in zip(P, P[1:]):
            if dashed:
                self._dash(d, a, b, LINE, 2 * SC)
            else:
                d.line([a, b], fill=LINE, width=2 * SC)
        a, b = P[-2], P[-1]
        ang = math.atan2(b[1] - a[1], b[0] - a[0])
        L = 10 * SC
        d.polygon([b, (b[0] - L * math.cos(ang - .42), b[1] - L * math.sin(ang - .42)),
                   (b[0] - L * math.cos(ang + .42), b[1] - L * math.sin(ang + .42))], fill=LINE)

    # ---------- draw.io
    def drawio_page(self, name):
        self.layout()
        cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>']
        val = lambda t: quoteattr(t).replace('\n', '&#xa;')
        cells.append(f'<mxCell id="title" value={val(self.title)} style="text;fontSize=18;fontStyle=1;align=left;verticalAlign=middle;" vertex="1" parent="1"><mxGeometry x="{PAD}" y="14" width="{self.W - 2 * PAD}" height="34" as="geometry"/></mxCell>')
        for i, (lname, w) in enumerate(self.lanes):
            cells.append(f'<mxCell id="lane{i}" value={val(lname)} style="swimlane;startSize={HEADER};fontStyle=1;fontSize=13;fillColor=#DCE5EF;swimlaneFillColor={"#FAFBFD" if i % 2 == 0 else "#F2F5F9"};strokeColor=#B7C3D0;html=0;whiteSpace=wrap;" vertex="1" parent="1"><mxGeometry x="{self.lx[i]}" y="{TOP}" width="{w}" height="{self.H - 30 - TOP}" as="geometry"/></mxCell>')
        dstyle = {
            'start': 'rounded=1;arcSize=40;', 'proc': 'rounded=1;arcSize=8;', 'leaf': 'rounded=1;arcSize=8;',
            'dec': 'rhombus;', 'end': 'rounded=1;arcSize=40;', 'fail': 'rounded=1;arcSize=40;',
            'yellow': 'rounded=0;dashed=1;', 'grey': 'rounded=0;', 'ref': 'rounded=0;strokeWidth=3;'}
        for nodes in self.rows:
            for n in nodes:
                fill, stroke, _, _ = STYLE[n['kind']]
                st = f"{dstyle[n['kind']]}whiteSpace=wrap;html=0;fillColor={fill};strokeColor={stroke};fontSize=12;"
                cells.append(f'<mxCell id="{n["id"]}" value={val(n["text"])} style="{st}" vertex="1" parent="lane{n["lane"]}"><mxGeometry x="{n["x"] - self.lx[n["lane"]]:.1f}" y="{n["y"] - TOP:.1f}" width="{n["w"]:.1f}" height="{n["h"]:.1f}" as="geometry"/></mxCell>')
        for k, e in enumerate(self.edges):
            pts = self.route(e)
            a, b = self.byid[e['src']], self.byid[e['dst']]

            def xy(p):
                side, fr = (p, .5) if isinstance(p, str) else (p[0], p[1])
                return {'b': (fr, 1), 't': (fr, 0), 'r': (1, fr), 'l': (0, fr)}[side]
            ex, ey = xy(e['sp']); nx, ny = xy(e['dp'])
            st = (f"edgeStyle=orthogonalEdgeStyle;rounded=0;html=0;endArrow=block;endFill=1;strokeColor={LINE};strokeWidth=2;fontSize=10;labelBackgroundColor=#FFFFFF;"
                  f"exitX={ex};exitY={ey};exitDx=0;exitDy=0;entryX={nx};entryY={ny};entryDx=0;entryDy=0;" + ("dashed=1;" if e['dashed'] else ""))
            way = ''.join(f'<mxPoint x="{x:.1f}" y="{y:.1f}"/>' for x, y in pts[1:-1])
            cells.append(f'<mxCell id="e{k}" value={val(e["label"])} style="{st}" edge="1" parent="1" source="{e["src"]}" target="{e["dst"]}"><mxGeometry relative="1" as="geometry"><Array as="points">{way}</Array></mxGeometry></mxCell>')
        if self.footer:
            cells.append(f'<mxCell id="footer" value={val(self.footer)} style="text;fontSize=12;fontStyle=1;align=left;" vertex="1" parent="1"><mxGeometry x="{PAD}" y="{self.H - 28}" width="{self.W - 2 * PAD}" height="24" as="geometry"/></mxCell>')
        model = f'<mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" page="0" math="0" shadow="0"><root>{"".join(cells)}</root></mxGraphModel>'
        return f'<diagram id={quoteattr(name)} name={quoteattr(name)}>{model}</diagram>'


def N(id, lane, kind, text, cx=.5, w=None):
    return dict(id=id, lane=lane, kind=kind, text=text, fx=cx, w=w)
