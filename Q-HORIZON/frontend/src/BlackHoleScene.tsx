import { useEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import { AdaptiveDpr } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ShaderMaterial, Vector2 } from 'three'
import type { WebGLRendererParameters } from 'three'
import blackHoleFragment from './black-hole.frag?raw'

const blackHoleVertex = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

type Pointer = RefObject<{ x: number; y: number }>

function BlackHole({ pointer }: { pointer: Pointer }) {
  const size = useThree((state) => state.size)
  const regress = useThree((state) => state.performance.regress)
  const pointerSample = useRef(new Vector2())
  const material = useMemo(
    () => new ShaderMaterial({
      vertexShader: blackHoleVertex,
      fragmentShader: blackHoleFragment,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uTime: { value: 0 },
        uAspect: { value: 1 },
        uPointer: { value: new Vector2() },
      },
    }),
    [],
  )

  useEffect(() => () => material.dispose(), [material])
  useFrame((_, delta) => {
    const { x, y } = pointer.current
    if (pointerSample.current.x !== x || pointerSample.current.y !== y) {
      pointerSample.current.set(x, y)
      regress()
    }
    material.uniforms.uTime.value += Math.min(delta, 0.08)
    material.uniforms.uAspect.value = size.width / Math.max(1, size.height)
    material.uniforms.uPointer.value.lerp(pointerSample.current, Math.min(1, delta * 3))
  })

  return (
    <mesh material={material} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  )
}

export default function BlackHoleScene({
  pointer,
  visible,
  graphicsOptions,
}: {
  pointer: Pointer
  visible: boolean
  graphicsOptions: WebGLRendererParameters
}) {
  return (
    <Canvas
      className="qh-hero-canvas"
      style={{ position: 'absolute', pointerEvents: 'none' }}
      dpr={[0.75, 1.15]}
      frameloop={visible ? 'always' : 'never'}
      performance={{ min: 0.75 }}
      gl={graphicsOptions}
    >
      <AdaptiveDpr />
      <BlackHole pointer={pointer} />
    </Canvas>
  )
}
