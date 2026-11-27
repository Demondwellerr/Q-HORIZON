varying vec2 vUv;
uniform float uTime;
uniform float uAspect;
uniform vec2 uPointer;

const float PI = 3.14159265;
const vec3 BACKGROUND = vec3(0.012, 0.020, 0.035);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x),
    mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float stars(vec2 uv, float scale, float threshold) {
  vec2 cell = floor(uv * scale);
  float seed = hash(cell);
  vec2 center = 0.25 + 0.5 * vec2(hash(cell + 17.0), hash(cell + 39.0));
  float dist = length(fract(uv * scale) - center);
  float size = mix(0.032, 0.11, hash(cell + 3.0));
  return (1.0 - smoothstep(0.0, size, dist)) * step(threshold, seed) * pow(seed, 10.0);
}

vec3 sky(vec3 direction) {
  vec2 skyPos = vec2(atan(direction.x, direction.z), asin(clamp(direction.y, -1.0, 1.0)));
  vec2 uv = skyPos / PI + vec2(0.52, 0.27);
  float dust = noise(uv * 34.0) * noise(uv * 81.0);
  float band = exp(-abs(skyPos.y + skyPos.x * 0.32 + 0.14) * 6.0);
  vec3 light = BACKGROUND * (0.62 + 0.7 * dust * band);
  light += vec3(0.72, 0.80, 1.00) * stars(uv, 550.0, 0.965) * 0.60;
  light += vec3(1.0, 0.79, 0.58) * stars(uv, 260.0, 0.982) * 0.78;
  return light;
}

vec3 diskEmission(vec3 p) {
  float r = length(p.xz);
  float a = atan(p.z, p.x);
  float edge = smoothstep(1.38, 1.70, r) * (1.0 - smoothstep(3.9, 5.05, r));
  float temperature = exp(-0.75 * (r - 1.52));
  float twist = a + 0.34 * r - uTime * 0.21 / pow(r, 1.25);
  vec2 orbit = vec2(cos(twist), sin(twist));
  float turbulence = noise(orbit * 7.0 + vec2(r * 2.0, -r));
  float lanes = 0.31 + 0.69 * pow(0.5 + 0.5 * sin(r * 62.0 + 5.2 * turbulence), 1.7);
  float filaments = 0.24 + 0.76 * noise(orbit * 18.0 + vec2(r * 9.0, r * 2.0));
  float particles = pow(noise(orbit * 53.0 + vec2(r * 21.0, r * 13.0)), 9.0);
  float approach = clamp(0.5 + p.x / (2.0 * r), 0.0, 1.0);
  float intensity = edge * temperature * (lanes * filaments * 2.25 + particles * 2.3);
  intensity *= 0.66 + 1.12 * approach;
  vec3 hot = mix(vec3(1.0, 0.125, 0.028), vec3(1.0, 0.78, 0.42), pow(temperature, 0.75));
  return hot * intensity;
}

void main() {
  vec2 uv = 2.0 * vUv - 1.0;
  uv.x *= uAspect;
  const float tilt = -0.13;
  uv = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt)) * uv;
  vec3 origin = vec3(uPointer.x * 0.75, 1.15 + uPointer.y * 0.52, -7.75);
  vec3 forward = normalize(-origin);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  vec3 up = cross(forward, right);
  vec3 ray = normalize(forward + 0.77 * (right * uv.x + up * uv.y));
  vec3 p = origin;
  vec3 light = vec3(0.0);
  float transmission = 1.0;
  float closest = length(p);
  bool escaped = true;

  for (int i = 0; i < 96; i++) {
    float r = length(p);
    closest = min(closest, r);
    if (r < 0.85) {
      escaped = false;
      break;
    }
    if (r > 9.0 && dot(ray, p) > 0.0) break;
    float distance = clamp(r * 0.16, 0.07, 0.57);
    ray = normalize(ray - p * 0.55 * distance / (r * r * r));
    vec3 next = p + distance * ray;

    if (p.y * next.y < 0.0) {
      vec3 atDisk = mix(p, next, p.y / (p.y - next.y));
      float a = length(atDisk.xz);
      if (a > 1.38 && a < 5.05) {
        vec3 emission = diskEmission(atDisk);
        light += transmission * emission;
        transmission *= 0.71;
      }
    }

    if (r > 1.40 && r < 5.30) {
      float atmosphere = exp(-abs(p.y) * 9.0) * exp(-abs(r - 2.25) * 0.98);
      light += transmission * atmosphere * distance * vec3(0.15, 0.039, 0.01);
    }
    p = next;
  }

  if (escaped) {
    light += sky(ray) * transmission;
  }
  float halo = exp(-abs(closest - 1.03) * 14.0) * exp(-length(uv) * 2.5);
  light += halo * vec3(0.14, 0.052, 0.017);
  vec3 color = 1.0 - exp(-1.35 * light);
  float fade = 1.0 - smoothstep(0.38, 1.0, max(abs(2.0 * vUv.x - 1.0), abs(2.0 * vUv.y - 1.0)));
  gl_FragColor = vec4(mix(BACKGROUND, color, fade), 1.0);
}
