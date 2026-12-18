import { radii } from "@/constants/theme"

import { createPageFold, CURL_MARGIN, deformPageVertex, type PageCurlPose, type PageSize } from "./pageCurl"

const COLUMNS = 32
const ROWS = 40
const STRIDE = 8

const vertexShader = `
  attribute vec3 a_position;
  attribute vec3 a_normal;
  attribute vec2 a_uv;
  uniform vec2 u_viewport;
  uniform vec2 u_margin;
  uniform vec2 u_focus;
  uniform float u_camera;
  varying vec3 v_normal;
  varying vec2 v_uv;

  void main() {
    float w = 1.0 - a_position.z / u_camera;
    vec2 projected = (a_position.xy - u_focus) + (u_focus + u_margin) * w;
    vec2 clip = projected * 2.0 / u_viewport - w;
    gl_Position = vec4(clip.x, -clip.y, -a_position.z / u_camera, w);
    v_normal = a_normal;
    v_uv = a_uv;
  }
`

const fragmentShader = `
  precision mediump float;
  varying vec3 v_normal;
  varying vec2 v_uv;
  uniform sampler2D u_print;
  uniform vec3 u_back;
  uniform vec2 u_page;

  void main() {
    vec2 point = v_uv * u_page;
    float radius = ${radii.lg.toFixed(1)};
    vec2 corner = max(abs(point - u_page * 0.5) - (u_page * 0.5 - radius), 0.0);
    float coverage = 1.0 - smoothstep(radius - 0.6, radius + 0.6, length(corner));
    if (coverage < 0.015) discard;

    vec4 print = texture2D(u_print, v_uv);
    float alpha = min(print.a, coverage);
    if (alpha < 0.015) discard;
    vec3 normal = normalize(v_normal) * (gl_FrontFacing ? 1.0 : -1.0);
    float diffuse = clamp(dot(normal, normalize(vec3(-0.36, -0.24, 1.0))), 0.0, 1.0);
    float grazing = 1.0 - abs(normal.z);
    float sheen = pow(max(0.0, dot(normal, normalize(vec3(-0.19, -0.12, 1.0)))), 18.0);
    vec3 paper = gl_FrontFacing ? print.rgb : mix(u_back, print.rgb, 0.085);
    float lighting = min(1.02, 0.69 + 0.33 * diffuse - 0.10 * grazing + 0.035 * sheen);
    gl_FragColor = vec4(paper * lighting * alpha, alpha);
  }
`

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) throw new Error("Unable to allocate the page-curl shader")
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const details = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(details ?? "Unable to compile the page-curl shader")
  }
  return shader
}

function createProgram(gl: WebGLRenderingContext) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexShader)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentShader)
  const program = gl.createProgram()
  if (!program) throw new Error("Unable to allocate the page-curl program")
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const details = gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw new Error(details ?? "Unable to link the page-curl program")
  }
  return program
}

function createMesh() {
  const vertices = new Float32Array((COLUMNS + 1) * (ROWS + 1) * STRIDE)
  const indices = new Uint16Array(COLUMNS * ROWS * 6)
  let index = 0
  for (let row = 0; row <= ROWS; row++) {
    for (let col = 0; col <= COLUMNS; col++) {
      const vertex = row * (COLUMNS + 1) + col
      vertices[vertex * STRIDE + 6] = col / COLUMNS
      vertices[vertex * STRIDE + 7] = row / ROWS
      if (col === COLUMNS || row === ROWS) continue
      const below = vertex + COLUMNS + 1
      indices.set([vertex, below, vertex + 1, vertex + 1, below, below + 1], index)
      index += 6
    }
  }
  return { vertices, indices }
}

function writeMesh(vertices: Float32Array, size: PageSize, fold: ReturnType<typeof createPageFold>) {
  for (let vertex = 0; vertex < vertices.length; vertex += STRIDE) {
    const point = deformPageVertex(vertices[vertex + 6] * size.width, vertices[vertex + 7] * size.height, fold)
    vertices[vertex] = point.x
    vertices[vertex + 1] = point.y
    vertices[vertex + 2] = point.z
  }
  for (let row = 0; row <= ROWS; row++) {
    for (let col = 0; col <= COLUMNS; col++) {
      const vertex = (row * (COLUMNS + 1) + col) * STRIDE
      const left = vertex - (col === 0 ? 0 : STRIDE)
      const right = vertex + (col === COLUMNS ? 0 : STRIDE)
      const above = vertex - (row === 0 ? 0 : (COLUMNS + 1) * STRIDE)
      const below = vertex + (row === ROWS ? 0 : (COLUMNS + 1) * STRIDE)
      const ux = vertices[right] - vertices[left]
      const uy = vertices[right + 1] - vertices[left + 1]
      const uz = vertices[right + 2] - vertices[left + 2]
      const vx = vertices[below] - vertices[above]
      const vy = vertices[below + 1] - vertices[above + 1]
      const vz = vertices[below + 2] - vertices[above + 2]
      const nx = uy * vz - uz * vy
      const ny = uz * vx - ux * vz
      const nz = ux * vy - uy * vx
      const length = Math.hypot(nx, ny, nz) || 1
      vertices[vertex + 3] = nx / length
      vertices[vertex + 4] = ny / length
      vertices[vertex + 5] = nz / length
    }
  }
}

export function createPageCurlRenderer(gl: WebGLRenderingContext, present = () => gl.flush()) {
  const program = createProgram(gl)
  const vertexBuffer = gl.createBuffer()
  const indexBuffer = gl.createBuffer()
  const texture = gl.createTexture()
  const { vertices, indices } = createMesh()
  const position = gl.getAttribLocation(program, "a_position")
  const normal = gl.getAttribLocation(program, "a_normal")
  const uv = gl.getAttribLocation(program, "a_uv")
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const viewport = uniform("u_viewport")
  const margin = uniform("u_margin")
  const focus = uniform("u_focus")
  const camera = uniform("u_camera")
  const page = uniform("u_page")
  const back = uniform("u_back")
  gl.useProgram(program)
  gl.uniform1i(uniform("u_print"), 0)
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(position)
  gl.enableVertexAttribArray(normal)
  gl.enableVertexAttribArray(uv)
  gl.vertexAttribPointer(position, 3, gl.FLOAT, false, STRIDE * 4, 0)
  gl.vertexAttribPointer(normal, 3, gl.FLOAT, false, STRIDE * 4, 12)
  gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, STRIDE * 4, 24)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.enable(gl.BLEND)
  gl.enable(gl.DEPTH_TEST)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.clearColor(0, 0, 0, 0)

  return {
    uploadTexture(upload: () => void) {
      gl.bindTexture(gl.TEXTURE_2D, texture)
      upload()
      return gl.getError() === gl.NO_ERROR
    },
    draw(size: PageSize, pose: PageCurlPose, dark: boolean) {
      const fold = createPageFold(size, pose)
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniform2f(viewport, size.width + CURL_MARGIN.x * 2, size.height + CURL_MARGIN.y * 2)
      gl.uniform2f(margin, CURL_MARGIN.x, CURL_MARGIN.y)
      gl.uniform2f(focus, fold.focusX, fold.focusY)
      gl.uniform1f(camera, fold.camera)
      gl.uniform2f(page, size.width, size.height)
      if (dark) gl.uniform3f(back, 0.19, 0.22, 0.18)
      else gl.uniform3f(back, 0.97, 0.95, 0.90)

      writeMesh(vertices, size, fold)
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW)
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0)
      present()
    },
    dispose() {
      gl.deleteTexture(texture)
      gl.deleteBuffer(vertexBuffer)
      gl.deleteBuffer(indexBuffer)
      gl.deleteProgram(program)
    },
  }
}
