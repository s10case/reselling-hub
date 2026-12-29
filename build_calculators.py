#!/usr/bin/env python3
"""Copies the four calculators from the tools site into the hub, restyled with the hub header/nav/footer.
Calculator logic (scripts), FAQ, JSON-LD and the v2.0 Etsy CTA are kept as-is; only URLs and chrome change."""
import os, re, shutil, json
from build_common import page, ROOT, BASE, webpage, crumbs

SRC = "/workspace/money-maker/deploy/tools-site"
MAP = {  # slug: hub path
    "auction-calculator": "tools/auction-calculator/",
    "ebay-fee-calculator": "tools/ebay-fee-calculator/",
    "debt-payoff-calculator": "tools/more/debt-payoff-calculator/",
    "pto-calculator": "tools/more/pto-calculator/",
}
LABELS = {"auction-calculator": "Auction Max-Bid Calculator", "ebay-fee-calculator": "eBay Fee Calculator",
          "debt-payoff-calculator": "Debt Payoff Calculator", "pto-calculator": "PTO Calculator"}

def hub_url_for_old(path):
    path = path.strip("/")
    if path == "":
        return BASE + "/tools/"
    if path in MAP:
        return BASE + "/" + MAP[path]
    if path.startswith("images/"):
        return BASE + "/assets/" + path[len("images/"):]
    return BASE + "/" + path

def rel_links(htmltext, slug):
    """Rewrite relative ../ links for the new location."""
    here = MAP[slug]
    depth = here.count("/")
    up = "../" * depth
    def repl(m):
        attr, target = m.group(1), m.group(2)
        if not target.startswith("../"):
            return m.group(0)
        t = target[3:]
        first = t.split("/")[0].split("#")[0]
        if first in MAP:
            dest = up + MAP[first]
        elif first == "images":
            dest = up + "assets/" + t[len("images/"):]
        elif first == "":
            dest = up + "tools/" + (t[1:] if t.startswith("#") else "")
            if t.startswith("#"):
                dest = up + "tools/" + t
        else:
            dest = up + t
        return f'{attr}="{dest}"'
    return re.sub(r'(href|src)="([^"]*)"', repl, htmltext)

def abs_urls(text):
    def repl(m):
        return hub_url_for_old(m.group(1))
    return re.sub(r"https://tools\.shippityshop\.com/([^\s\"'<]*)", repl, text)

DROP = (":root", "*", "body", "a", "header", ".nav", ".brand", ".nav-links", "footer", ".hero")
def scope_css(css):
    css = re.sub(r"/\*[\s\S]*?\*/", "", css)
    out, i = [], 0
    while i < len(css):
        j = css.find("{", i)
        if j < 0:
            break
        sel = css[i:j].strip()
        if sel.startswith("@media"):
            # find matching close
            depth, k = 1, j + 1
            while depth and k < len(css):
                depth += css[k] == "{"; depth -= css[k] == "}"; k += 1
            inner = scope_css(css[j + 1:k - 1])
            out.append(sel + "{" + inner + "}")
            i = k
            continue
        k = css.find("}", j)
        body = css[j + 1:k]
        parts = [p.strip() for p in sel.split(",")]
        keep = [p for p in parts if not any(p == d or p.startswith(d + " ") or p.startswith(d + ":") or p.startswith(d + ".") and d in ("header", "footer") for d in DROP)]
        if keep:
            out.append(",".join("main.calc-main " + p if p != ".wrap" else "main.calc-main.wrap" for p in keep) + "{" + body + "}")
        i = k + 1
    return "\n".join(out)

def build():
    os.makedirs(os.path.join(ROOT, "assets"), exist_ok=True)
    for f in os.listdir(os.path.join(SRC, "images")):
        shutil.copy2(os.path.join(SRC, "images", f), os.path.join(ROOT, "assets", f))
    for slug, dest in MAP.items():
        src = open(os.path.join(SRC, slug, "index.html")).read()
        title = re.search(r"<title>(.*?)</title>", src, re.S).group(1)
        desc = re.search(r'<meta name="description" content="([^"]*)"', src).group(1)
        import html as H
        title, desc = H.unescape(title), H.unescape(desc)
        css = re.search(r"<style>([\s\S]*?)</style>", src).group(1)
        lds = re.findall(r'<script type="application/ld\+json">\s*([\s\S]*?)\s*</script>', src)
        header = re.search(r"<header>([\s\S]*?)</header>", src).group(1)
        h1 = re.search(r"<h1>([\s\S]*?)</h1>", header).group(1)
        hp = re.search(r"<p>([\s\S]*?)</p>", header)
        main = re.search(r"<main[^>]*>([\s\S]*?)</main>", src).group(1)
        after = src[src.find("</footer>") + len("</footer>"):]
        scripts = "\n".join(re.findall(r"<script>[\s\S]*?</script>", after))
        ld = [json.loads(abs_urls(x)) for x in lds]
        for x in ld:
            if x.get("@type") == "BreadcrumbList":
                items = x["itemListElement"]
                items[0]["name"] = "Home"; items[0]["item"] = BASE + "/"
                items.insert(1, {"@type": "ListItem", "position": 2, "name": "Tools", "item": BASE + "/tools/"})
                if "/more/" in dest:
                    items.insert(2, {"@type": "ListItem", "position": 3, "name": "More free tools", "item": BASE + "/tools/more/"})
                for n, it in enumerate(items, 1):
                    it["position"] = n
        main = abs_urls(rel_links(main, slug))
        scripts = abs_urls(rel_links(scripts, slug))
        depth = dest.count("/")
        up = "../" * depth
        more_note = ""
        if "/more/" in dest:
            more_note = f'<p class="wrap" style="margin:10px auto 0"><a href="{up}tools/more/">&larr; More free tools</a></p>'
        body = more_note + f'<main class="wrap calc-main" style="padding-top:24px">{main}</main>'
        # page() wraps body in <main class="prose">; use a custom wrapper instead by post-processing
        page(dest + "index.html", title, desc, body, ld=ld, hero=(h1, hp.group(1) if hp else ""),
             extra_head="<style>\n" + scope_css(css) + "\nmain.calc-main{padding-bottom:48px}\n</style>",
             extra_js=scripts)
        p = os.path.join(ROOT, dest, "index.html")
        s = open(p).read()
        s = s.replace('<main class="prose">\n' + more_note + '<main',
                      more_note + '\n<main', 1)
        s = s.replace("</main>\n</main>", "</main>", 1)
        # og image from original
        og = re.search(r'<meta property="og:image" content="([^"]*)"', src)
        if og:
            s = s.replace(f'<meta property="og:image" content="{BASE}/assets/og-image.jpg">', f'<meta property="og:image" content="{abs_urls(og.group(1))}">')
        if slug == "auction-calculator":
            prefill = '''<script>
(function(){
  var p=new URLSearchParams(location.search);
  [['resale','resale'],['bp','bp'],['tax','tax']].forEach(function(pair){
    var v=p.get(pair[0]), el=document.getElementById(pair[1]);
    if(v!==null&&v!==''&&el&&isFinite(Number(v))&&Number(v)>=0){el.value=Number(v);el.dispatchEvent(new Event('input',{bubbles:true}));}
  });
})();
</script>
'''
            s=s.replace("</body>",prefill+"</body>",1)
        open(p, "w").write(s)
        print("built", dest)

if __name__ == "__main__":
    build()

def build_more():
    title = "More Free Tools: Debt Payoff & PTO Calculators | ShippityShop"
    desc = "More free ShippityShop calculators: compare debt snowball and avalanche payoff plans, and estimate 2027 PTO and vacation hours earned per paycheck."
    cards = [("debt-payoff-calculator/", "Free Debt Payoff Calculator", "Compare snowball and avalanche payoff plans."),
             ("pto-calculator/", "Free 2027 PTO Calculator", "Estimate vacation hours earned per paycheck and plan time off.")]
    body = '<section><div class="wrap"><p><a href="../">&larr; Back to reseller tools</a></p><div class="hub-grid">' + "".join(
        f'<article class="hub-card tool-card"><h3><a href="{u}">{t}</a></h3><p>{d}</p><a class="btn" href="{u}">Open calculator</a></article>' for u, t, d in cards) + '</div></div></section>'
    page("tools/more/index.html", title, desc, body, [webpage("tools/more/", title, desc, "CollectionPage"), crumbs("tools/more/", "More free tools")],
         hero=("More free tools", "Free calculators for debt payoff and paid time off."))

if __name__ == "__main__":
    build_more()
