'use strict';

function createAtlas(openPlace) {
  const view = document.getElementById('atlas-view');
  const canvas = document.getElementById('atlas-points');
  const tiles = document.getElementById('atlas-tiles');
  const ctx = canvas.getContext('2d');
  const size = 256;
  const images = new Map();
  let results = [], visible = false, zoom = 8, drag, hits = [];
  let center = project([41.7, 27.5]);

  function project([lon, lat]) {
    const rad = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
    return [(lon + 180) / 360, (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2];
  }

  function fit() {
    if (!visible) return;
    if (results.length) {
      let left = 1, right = 0, top = 1, bottom = 0;
      for (const {points} of results) {
        for (const [x, y] of points) {
          left = Math.min(left,x); right = Math.max(right,x);
          top = Math.min(top,y); bottom = Math.max(bottom,y);
        }
      }
      center = [(left + right) / 2, (top + bottom) / 2];
      const ratio = Math.min(Math.max(1,view.clientWidth-40) / Math.max(right-left, 1e-9),
        Math.max(1,view.clientHeight-40) / Math.max(bottom-top, 1e-9));
      zoom = Math.max(1,Math.min(15,Math.floor(Math.log2(ratio / size))));
    }
    draw();
  }

  function drawTiles(width, height, left, top, count) {
    const used = new Set();
    for (let y = Math.max(0, Math.floor(top/size)); y < count && y*size < top+height; y++) {
      for (let x = Math.floor(left/size); x*size < left+width; x++) {
        const key = `${zoom}/${x}/${y}`;
        let image = images.get(key);
        if (!image) {
          image = new Image(size,size);
          image.alt = '';
          image.src = `https://tile.openstreetmap.org/${zoom}/${(x%count+count)%count}/${y}.png`;
          tiles.append(image);
          images.set(key,image);
        }
        image.style.transform = `translate(${Math.round(x*size-left)}px,${Math.round(y*size-top)}px)`;
        used.add(key);
      }
    }
    for (const [key,image] of images) {
      if (!used.has(key)) {
        image.remove();
        images.delete(key);
      }
    }
  }

  function draw() {
    if (!visible) return;
    const width = view.clientWidth, height = view.clientHeight;
    const count = 2 ** zoom, world = size * count;
    const left = center[0]*world-width/2, top = center[1]*world-height/2;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width*scale;
    canvas.height = height*scale;
    ctx.scale(scale,scale);
    drawTiles(width,height,left,top,count);
    hits = [];
    for (const {place,points} of results) {
      const pixels = points.map(([x,y]) => [x*world-left,y*world-top]);
      if (pixels.length === 1) {
        const [[x,y]] = pixels;
        if (x<-8 || x>width+8 || y<-8 || y>height+8) continue;
        ctx.beginPath();
        ctx.arc(x,y,4.5,0,Math.PI*2);
        ctx.fillStyle = '#146655';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.beginPath();
        pixels.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
        ctx.strokeStyle = '#9c3919';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      hits.push({place,pixels});
    }
  }

  function move(dx, dy) {
    const world = size * 2 ** zoom;
    center = [Math.max(0,Math.min(1,center[0]-dx/world)),Math.max(0,Math.min(1,center[1]-dy/world))];
    draw();
  }

  function changeZoom(delta) {
    zoom = Math.max(1,Math.min(19,zoom+delta));
    draw();
  }

  function distance(x,y,a,b) {
    const dx = b[0]-a[0], dy = b[1]-a[1];
    const t = Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy || 1)));
    return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    drag = {x:event.clientX,y:event.clientY,moved:false};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!drag) return;
    const dx=event.clientX-drag.x, dy=event.clientY-drag.y;
    if (!drag.moved && Math.hypot(dx,dy)<4) return;
    drag = {x:event.clientX,y:event.clientY,moved:true};
    move(dx,dy);
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerup', event => {
    const click = drag && !drag.moved;
    drag = null;
    if (!click) return;
    const {left,top} = canvas.getBoundingClientRect();
    let nearest, best = 10;
    for (const {place,pixels} of hits) {
      for (let i=0;i<pixels.length;i++) {
        const d = distance(event.clientX-left,event.clientY-top,pixels[i],pixels[i+1] ?? pixels[i]);
        if (d < best) { nearest=place; best=d; }
      }
    }
    if (nearest) openPlace(nearest);
  });
  canvas.addEventListener('keydown', event => {
    const arrows = {ArrowLeft:[48,0],ArrowRight:[-48,0],ArrowUp:[0,48],ArrowDown:[0,-48]};
    if (arrows[event.key]) move(...arrows[event.key]);
    else if (event.key==='+' || event.key==='=') changeZoom(1);
    else if (event.key==='-') changeZoom(-1);
    else return;
    event.preventDefault();
  });
  document.getElementById('fit-atlas').addEventListener('click',fit);
  document.getElementById('zoom-in').addEventListener('click',() => changeZoom(1));
  document.getElementById('zoom-out').addEventListener('click',() => changeZoom(-1));
  new ResizeObserver(draw).observe(view);
  return {
    setVisible(value) {
      visible = value;
      if (visible) fit();
    },
    setResults(places) {
      results = places.map(place => ({place,points:place.coordinates.map(project)}));
      const count = places.length.toLocaleString('ar-SA-u-nu-arab');
      document.getElementById('atlas-count').textContent = `${count} موقع ومسار مطابق. النقاط خضراء والمسارات بنية.`;
      fit();
    }
  };
}
