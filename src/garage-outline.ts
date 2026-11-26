import {
  BackSide, Color, Group, Mesh, MeshBasicMaterial, NotEqualStencilFunc,
  ReplaceStencilOp, ShaderMaterial, Vector2,
} from 'three'

export function createGarageOutline() {
  const root = new Group()
  root.renderOrder = 1
  const viewport = new Vector2(1, 1)
  // Mark the visible pixels of the whole assembly after the opaque scene has drawn.
  const mask = new MeshBasicMaterial({
    colorWrite: false, depthWrite: false,
    stencilWrite: true, stencilRef: 1, stencilZPass: ReplaceStencilOp,
  })
  const rim = new ShaderMaterial({
    side: BackSide, depthWrite: false,
    stencilWrite: true, stencilWriteMask: 0, stencilRef: 1, stencilFunc: NotEqualStencilFunc,
    uniforms: {
      viewport: { value: viewport },
      tint: { value: new Color(0xffc475) },
    },
    vertexShader: `
      uniform vec2 viewport;

      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec4 center = projectionMatrix * modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 direction = (clip.xy / clip.w - center.xy / center.w) * viewport;
        direction /= max(length(direction), 0.0001);
        clip.xy += direction * (4.0 / viewport) * clip.w;
        gl_Position = clip;
      }
    `,
    fragmentShader: `
      uniform vec3 tint;

      void main() {
        gl_FragColor = vec4(tint, 1.0);
        #include <colorspace_fragment>
      }
    `,
  })
  let target: Group | null = null

  function select(next: Group | null) {
    if (target === next) return
    target = next
    root.clear()
    if (!target) return
    target.updateWorldMatrix(true, true)
    target.traverseVisible((object) => {
      if (!(object instanceof Mesh)) return
      // Equipment primitives are centered at their local origin. Both draws share the source geometry.
      const surface = new Mesh(object.geometry, mask)
      const border = new Mesh(object.geometry, rim)
      border.renderOrder = 1
      for (const copy of [surface, border]) {
        copy.matrixAutoUpdate = false
        copy.matrix.copy(object.matrixWorld)
        root.add(copy)
      }
    })
  }

  return { root, viewport, select }
}
