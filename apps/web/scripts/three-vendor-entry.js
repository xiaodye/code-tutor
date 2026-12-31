import * as THREE_CORE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

// 将 Three.js 核心与教学高频扩展统一挂载到可扩展全局对象，供经典脚本沙箱课件直接实例化。
window.THREE = Object.assign({}, THREE_CORE, {
  OrbitControls,
  CSS2DRenderer,
  CSS2DObject,
});
