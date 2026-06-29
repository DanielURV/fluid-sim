class FluidSimulation {
    constructor(canvas) {
        this.canvas = canvas;
        this.gl = canvas.getContext('webgl', { alpha: true, depth: false, stencil: false, antialias: false, preserveDrawingBuffer: false });
        if (!this.gl) throw new Error('WebGL not supported');

        const gl = this.gl;
        gl.getExtension('OES_texture_half_float');
        gl.getExtension('OES_texture_half_float_linear');

        this.config = {
            SIM_RESOLUTION: 128,
            DYE_RESOLUTION: 1024,
            DENSITY_DISSIPATION: 1.0,
            VELOCITY_DISSIPATION: 0.2,
            PRESSURE: 0.8,
            PRESSURE_ITERATIONS: 20,
            CURL: 30,
            SPLAT_RADIUS: 0.25,
            SPLAT_FORCE: 6000,
            BLOOM_INTENSITY: 0.4,
            BLOOM_THRESHOLD: 0.6,
            BLOOM_ITERATIONS: 8,
        };

        this.pointers = [{ id: -1, texcoordX: 0, texcoordY: 0, prevTexcoordX: 0, prevTexcoordY: 0, deltaX: 0, deltaY: 0, down: false, moved: false, color: [0, 0, 1] }];
        this.splatStack = [];
        this.programs = {};
        this.bloomFramebuffers = [];

        this._initGL();
        this._initFramebuffers();
        this._initBloomFramebuffers();
    }

    _compileShader(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            console.error(gl.getShaderInfoLog(shader));
        }
        return shader;
    }

    _createProgram(vertexSource, fragmentSource) {
        const gl = this.gl;
        const program = gl.createProgram();
        const vs = this._compileShader(gl.VERTEX_SHADER, vertexSource);
        const fs = this._compileShader(gl.FRAGMENT_SHADER, fragmentSource);
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            console.error(gl.getProgramInfoLog(program));
        }

        const uniforms = {};
        const uniformCount = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < uniformCount; i++) {
            const info = gl.getActiveUniform(program, i);
            uniforms[info.name] = gl.getUniformLocation(program, info.name);
        }

        return { program, uniforms };
    }

    _initGL() {
        const gl = this.gl;

        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(0);

        this.programs.clear = this._createProgram(SHADER.baseVertex, SHADER.clear);
        this.programs.display = this._createProgram(SHADER.baseVertex, SHADER.display);
        this.programs.splat = this._createProgram(SHADER.baseVertex, SHADER.splat);
        this.programs.advection = this._createProgram(SHADER.baseVertex, SHADER.advection);
        this.programs.divergence = this._createProgram(SHADER.baseVertex, SHADER.divergence);
        this.programs.curl = this._createProgram(SHADER.baseVertex, SHADER.curl);
        this.programs.vorticity = this._createProgram(SHADER.baseVertex, SHADER.vorticity);
        this.programs.pressure = this._createProgram(SHADER.baseVertex, SHADER.pressure);
        this.programs.gradientSubtract = this._createProgram(SHADER.baseVertex, SHADER.gradientSubtract);
        this.programs.bloomPrefilter = this._createProgram(SHADER.baseVertex, SHADER.bloomPrefilter);
        this.programs.bloomBlur = this._createProgram(SHADER.baseVertex, SHADER.bloomBlur);
        this.programs.bloomFinal = this._createProgram(SHADER.baseVertex, SHADER.bloomFinal);
    }

    _createFBO(w, h, internalFormat, format, type, filter) {
        const gl = this.gl;
        gl.activeTexture(gl.TEXTURE0);
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);

        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        gl.viewport(0, 0, w, h);
        gl.clear(gl.COLOR_BUFFER_BIT);

        return { texture, fbo, width: w, height: h, attach(id) { gl.activeTexture(gl.TEXTURE0 + id); gl.bindTexture(gl.TEXTURE_2D, texture); return id; } };
    }

    _createDoubleFBO(w, h, internalFormat, format, type, filter) {
        let fbo1 = this._createFBO(w, h, internalFormat, format, type, filter);
        let fbo2 = this._createFBO(w, h, internalFormat, format, type, filter);
        return {
            width: w, height: h,
            get read() { return fbo1; },
            set read(v) { fbo1 = v; },
            get write() { return fbo2; },
            set write(v) { fbo2 = v; },
            swap() { const temp = fbo1; fbo1 = fbo2; fbo2 = temp; }
        };
    }

    _getResolution(resolution) {
        let aspectRatio = this.gl.drawingBufferWidth / this.gl.drawingBufferHeight;
        if (aspectRatio < 1) aspectRatio = 1.0 / aspectRatio;
        const min = Math.round(resolution);
        const max = Math.round(resolution * aspectRatio);
        return this.gl.drawingBufferWidth > this.gl.drawingBufferHeight ? { width: max, height: min } : { width: min, height: max };
    }

    _initFramebuffers() {
        const gl = this.gl;
        const halfFloat = gl.getExtension('OES_texture_half_float');
        const type = halfFloat ? halfFloat.HALF_FLOAT_OES : gl.UNSIGNED_BYTE;
        const filter = gl.LINEAR;

        const simRes = this._getResolution(this.config.SIM_RESOLUTION);
        const dyeRes = this._getResolution(this.config.DYE_RESOLUTION);

        this.simWidth = simRes.width;
        this.simHeight = simRes.height;
        this.dyeWidth = dyeRes.width;
        this.dyeHeight = dyeRes.height;

        this.density = this._createDoubleFBO(dyeRes.width, dyeRes.height, gl.RGBA, gl.RGBA, type, filter);
        this.velocity = this._createDoubleFBO(simRes.width, simRes.height, gl.RGBA, gl.RGBA, type, filter);
        this.divergenceFBO = this._createFBO(simRes.width, simRes.height, gl.RGBA, gl.RGBA, type, gl.NEAREST);
        this.curlFBO = this._createFBO(simRes.width, simRes.height, gl.RGBA, gl.RGBA, type, gl.NEAREST);
        this.pressureDB = this._createDoubleFBO(simRes.width, simRes.height, gl.RGBA, gl.RGBA, type, gl.NEAREST);
    }

    _initBloomFramebuffers() {
        const gl = this.gl;
        const halfFloat = gl.getExtension('OES_texture_half_float');
        const type = halfFloat ? halfFloat.HALF_FLOAT_OES : gl.UNSIGNED_BYTE;

        let res = this._getResolution(256);
        this.bloom = this._createFBO(res.width, res.height, gl.RGBA, gl.RGBA, type, gl.LINEAR);
        this.bloomFramebuffers = [];
        for (let i = 0; i < this.config.BLOOM_ITERATIONS; i++) {
            const w = res.width >> (i + 1);
            const h = res.height >> (i + 1);
            if (w < 2 || h < 2) break;
            this.bloomFramebuffers.push(this._createFBO(w, h, gl.RGBA, gl.RGBA, type, gl.LINEAR));
        }
    }

    _blit(target) {
        const gl = this.gl;
        if (target == null) {
            gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        } else {
            gl.viewport(0, 0, target.width, target.height);
            gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        }
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    splat(x, y, dx, dy, color) {
        const gl = this.gl;
        const prog = this.programs.splat;
        gl.useProgram(prog.program);
        gl.uniform1i(prog.uniforms.uTarget, this.velocity.read.attach(0));
        gl.uniform1f(prog.uniforms.aspectRatio, this.canvas.width / this.canvas.height);
        gl.uniform2f(prog.uniforms.point, x, y);
        gl.uniform3f(prog.uniforms.color, dx, dy, 0.0);
        gl.uniform1f(prog.uniforms.radius, this._correctRadius(this.config.SPLAT_RADIUS / 100.0));
        this._blit(this.velocity.write);
        this.velocity.swap();

        gl.uniform1i(prog.uniforms.uTarget, this.density.read.attach(0));
        gl.uniform3f(prog.uniforms.color, color[0], color[1], color[2]);
        this._blit(this.density.write);
        this.density.swap();
    }

    _correctRadius(radius) {
        const aspectRatio = this.canvas.width / this.canvas.height;
        if (aspectRatio > 1) radius *= aspectRatio;
        return radius;
    }

    step(dt) {
        const gl = this.gl;

        gl.disable(gl.BLEND);

        const prog_curl = this.programs.curl;
        gl.useProgram(prog_curl.program);
        gl.uniform2f(prog_curl.uniforms.texelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
        gl.uniform1i(prog_curl.uniforms.uVelocity, this.velocity.read.attach(0));
        this._blit(this.curlFBO);

        const prog_vort = this.programs.vorticity;
        gl.useProgram(prog_vort.program);
        gl.uniform2f(prog_vort.uniforms.texelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
        gl.uniform1i(prog_vort.uniforms.uVelocity, this.velocity.read.attach(0));
        gl.uniform1i(prog_vort.uniforms.uCurl, this.curlFBO.attach(1));
        gl.uniform1f(prog_vort.uniforms.curl, this.config.CURL);
        gl.uniform1f(prog_vort.uniforms.dt, dt);
        this._blit(this.velocity.write);
        this.velocity.swap();

        const prog_div = this.programs.divergence;
        gl.useProgram(prog_div.program);
        gl.uniform2f(prog_div.uniforms.texelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
        gl.uniform1i(prog_div.uniforms.uVelocity, this.velocity.read.attach(0));
        this._blit(this.divergenceFBO);

        const prog_clear = this.programs.clear;
        gl.useProgram(prog_clear.program);
        gl.uniform1i(prog_clear.uniforms.uTexture, this.pressureDB.read.attach(0));
        gl.uniform1f(prog_clear.uniforms.value, this.config.PRESSURE);
        this._blit(this.pressureDB.write);
        this.pressureDB.swap();

        const prog_pressure = this.programs.pressure;
        gl.useProgram(prog_pressure.program);
        gl.uniform2f(prog_pressure.uniforms.texelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
        gl.uniform1i(prog_pressure.uniforms.uDivergence, this.divergenceFBO.attach(0));
        for (let i = 0; i < this.config.PRESSURE_ITERATIONS; i++) {
            gl.uniform1i(prog_pressure.uniforms.uPressure, this.pressureDB.read.attach(1));
            this._blit(this.pressureDB.write);
            this.pressureDB.swap();
        }

        const prog_grad = this.programs.gradientSubtract;
        gl.useProgram(prog_grad.program);
        gl.uniform2f(prog_grad.uniforms.texelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
        gl.uniform1i(prog_grad.uniforms.uPressure, this.pressureDB.read.attach(0));
        gl.uniform1i(prog_grad.uniforms.uVelocity, this.velocity.read.attach(1));
        this._blit(this.velocity.write);
        this.velocity.swap();

        const prog_adv = this.programs.advection;
        gl.useProgram(prog_adv.program);
        gl.uniform2f(prog_adv.uniforms.texelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
        gl.uniform1i(prog_adv.uniforms.uVelocity, this.velocity.read.attach(0));
        gl.uniform1i(prog_adv.uniforms.uSource, this.velocity.read.attach(0));
        gl.uniform1f(prog_adv.uniforms.dt, dt);
        gl.uniform1f(prog_adv.uniforms.dissipation, this.config.VELOCITY_DISSIPATION);
        gl.uniform2f(prog_adv.uniforms.dyeTexelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
        this._blit(this.velocity.write);
        this.velocity.swap();

        gl.uniform2f(prog_adv.uniforms.dyeTexelSize, 1.0 / this.dyeWidth, 1.0 / this.dyeHeight);
        gl.uniform1i(prog_adv.uniforms.uVelocity, this.velocity.read.attach(0));
        gl.uniform1i(prog_adv.uniforms.uSource, this.density.read.attach(1));
        gl.uniform1f(prog_adv.uniforms.dissipation, this.config.DENSITY_DISSIPATION);
        this._blit(this.density.write);
        this.density.swap();
    }

    applyBloom(source) {
        const gl = this.gl;
        if (this.bloomFramebuffers.length < 2) return;

        let last = source;

        gl.disable(gl.BLEND);

        const prog_pre = this.programs.bloomPrefilter;
        gl.useProgram(prog_pre.program);
        const knee = this.config.BLOOM_THRESHOLD * 0.7;
        gl.uniform3f(prog_pre.uniforms.curve, this.config.BLOOM_THRESHOLD - knee, knee * 2.0, 0.25 / knee);
        gl.uniform1f(prog_pre.uniforms.threshold, this.config.BLOOM_THRESHOLD);
        gl.uniform1i(prog_pre.uniforms.uTexture, source.attach(0));
        this._blit(this.bloom);

        const prog_blur = this.programs.bloomBlur;
        gl.useProgram(prog_blur.program);
        last = this.bloom;
        for (let i = 0; i < this.bloomFramebuffers.length; i++) {
            const dest = this.bloomFramebuffers[i];
            gl.uniform2f(prog_blur.uniforms.texelSize, 1.0 / last.width, 1.0 / last.height);
            gl.uniform1i(prog_blur.uniforms.uTexture, last.attach(0));
            this._blit(dest);
            last = dest;
        }

        gl.blendFunc(gl.ONE, gl.ONE);
        gl.enable(gl.BLEND);

        for (let i = this.bloomFramebuffers.length - 2; i >= 0; i--) {
            const dest = this.bloomFramebuffers[i];
            gl.uniform2f(prog_blur.uniforms.texelSize, 1.0 / last.width, 1.0 / last.height);
            gl.uniform1i(prog_blur.uniforms.uTexture, last.attach(0));
            this._blit(dest);
            last = dest;
        }

        gl.disable(gl.BLEND);

        const prog_final = this.programs.bloomFinal;
        gl.useProgram(prog_final.program);
        gl.uniform1i(prog_final.uniforms.uTexture, last.attach(0));
        gl.uniform1f(prog_final.uniforms.intensity, this.config.BLOOM_INTENSITY);
        this._blit(this.bloom);
    }

    render(target) {
        const gl = this.gl;

        this.applyBloom(this.density.read);

        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.enable(gl.BLEND);

        const prog = this.programs.display;
        gl.useProgram(prog.program);
        gl.uniform1i(prog.uniforms.uTexture, this.density.read.attach(0));
        gl.uniform1i(prog.uniforms.uBloom, this.bloom.attach(1));
        gl.uniform1f(prog.uniforms.bloomIntensity, this.config.BLOOM_INTENSITY);
        this._blit(target);
    }

    resize() {
        const w = this.canvas.clientWidth;
        const h = this.canvas.clientHeight;
        if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
            this._initFramebuffers();
            this._initBloomFramebuffers();
        }
    }
}
