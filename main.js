const canvas = document.getElementById('canvas');
canvas.width = canvas.clientWidth;
canvas.height = canvas.clientHeight;

const sim = new FluidSimulation(canvas);

let dyeColor = { r: 0, g: 1, b: 1 };
let splatRadius = 80;

function hexToRgb(hex) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    return { r, g, b };
}

function generateColor() {
    const c = HSVtoRGB(Math.random(), 1.0, 1.0);
    return [c.r * 0.15, c.g * 0.15, c.b * 0.15];
}

function HSVtoRGB(h, s, v) {
    const i = Math.floor(h * 6);
    const f = h * 6 - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);
    let r, g, b;
    switch (i % 6) {
        case 0: r = v; g = t; b = p; break;
        case 1: r = q; g = v; b = p; break;
        case 2: r = p; g = v; b = t; break;
        case 3: r = p; g = q; b = v; break;
        case 4: r = t; g = p; b = v; break;
        case 5: r = v; g = p; b = q; break;
    }
    return { r, g, b };
}

function randomSplats(count) {
    for (let i = 0; i < count; i++) {
        const color = generateColor();
        const x = Math.random();
        const y = Math.random();
        const dx = 1000 * (Math.random() - 0.5);
        const dy = 1000 * (Math.random() - 0.5);
        sim.splat(x, y, dx, dy, color);
    }
}

let pointer = { x: 0, y: 0, prevX: 0, prevY: 0, down: false };

canvas.addEventListener('pointerdown', (e) => {
    pointer.down = true;
    pointer.x = e.offsetX / canvas.clientWidth;
    pointer.y = 1.0 - e.offsetY / canvas.clientHeight;
    pointer.prevX = pointer.x;
    pointer.prevY = pointer.y;
});

canvas.addEventListener('pointermove', (e) => {
    pointer.prevX = pointer.x;
    pointer.prevY = pointer.y;
    pointer.x = e.offsetX / canvas.clientWidth;
    pointer.y = 1.0 - e.offsetY / canvas.clientHeight;

    if (pointer.down) {
        const dx = (pointer.x - pointer.prevX) * sim.config.SPLAT_FORCE;
        const dy = (pointer.y - pointer.prevY) * sim.config.SPLAT_FORCE;
        const color = [dyeColor.r * 0.3, dyeColor.g * 0.3, dyeColor.b * 0.3];
        sim.splat(pointer.x, pointer.y, dx, dy, color);
    }
});

canvas.addEventListener('pointerup', () => { pointer.down = false; });
canvas.addEventListener('pointerleave', () => { pointer.down = false; });

canvas.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
canvas.addEventListener('touchmove', (e) => { e.preventDefault(); }, { passive: false });

document.getElementById('color').addEventListener('input', (e) => {
    dyeColor = hexToRgb(e.target.value);
});

document.getElementById('radius').addEventListener('input', (e) => {
    sim.config.SPLAT_RADIUS = e.target.value / 100 * 0.5;
});

document.getElementById('viscosity').addEventListener('input', (e) => {
    sim.config.VELOCITY_DISSIPATION = e.target.value / 100 * 2.0;
});

document.getElementById('diffusion').addEventListener('input', (e) => {
    sim.config.DENSITY_DISSIPATION = e.target.value / 100 * 4.0;
});

document.getElementById('reset').addEventListener('click', () => {
    sim._initFramebuffers();
    sim._initBloomFramebuffers();
});

document.getElementById('screenshot').addEventListener('click', () => {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = canvas.width;
    tempCanvas.height = canvas.height;
    const ctx = tempCanvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
    ctx.drawImage(canvas, 0, 0);
    const link = document.createElement('a');
    link.download = `fluid-${Date.now()}.png`;
    link.href = tempCanvas.toDataURL('image/png');
    link.click();
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'h' || e.key === 'H') {
        document.getElementById('ui').classList.toggle('hidden');
    }
});

let ambientTimer = 0;
let lastTime = Date.now();

randomSplats(Math.floor(Math.random() * 5) + 5);

function update() {
    const now = Date.now();
    const dt = Math.min((now - lastTime) / 1000, 0.016666);
    lastTime = now;

    sim.resize();

    ambientTimer += dt;
    if (ambientTimer > 1.5) {
        ambientTimer = 0;
        const color = generateColor();
        const x = Math.random();
        const y = Math.random();
        const angle = Math.random() * Math.PI * 2;
        const force = 200 + Math.random() * 400;
        sim.splat(x, y, Math.cos(angle) * force, Math.sin(angle) * force, color);
    }

    sim.step(dt);
    sim.render(null);

    requestAnimationFrame(update);
}

update();
