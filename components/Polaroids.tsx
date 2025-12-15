import React, { useMemo, useRef, useEffect } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { randomSpherePoint } from '../utils/math';
import { TreeMode } from '../types';

interface PolaroidsProps {
  mode: string;
  urls: string[];
  focusedIndex: number | null;
}

// Individual Polaroid Item
const PolaroidItem: React.FC<{ 
    url: string; 
    mode: string; 
    index: number; 
    total: number; 
    focusedIndex: number | null; 
}> = ({ 
  url, 
  mode, 
  index, 
  total,
  focusedIndex
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const texture = useLoader(THREE.TextureLoader, url);

  useEffect(() => {
    if (texture) {
      texture.center.set(0.5, 0.5);
      texture.colorSpace = THREE.SRGBColorSpace;
    }
  }, [texture]);

  // Static positions
  const chaosPos = useMemo(() => randomSpherePoint(14), []);
  
  // Tree position
  const treeTargetPos = useMemo(() => {
    const radiusBase = 4.8; 
    const treeHeight = 9.0;
    const heightRatio = 1 - (index / Math.max(total, 1)); 
    const randomHeightOffset = (Math.sin(index * 12.34) + 1) * 1.0; 
    const yPos = (heightRatio * treeHeight * 0.8) + randomHeightOffset;
    const rAtHeight = Math.max(0.5, radiusBase * (1 - (yPos / treeHeight)));
    const angle = (index * 0.8) + (index * index * 0.05); 
    return new THREE.Vector3(rAtHeight * Math.cos(angle), yPos - 5, rAtHeight * Math.sin(angle)); 
  }, [index, total]);

  // Focus Position (Center Screen)
  const focusPos = useMemo(() => new THREE.Vector3(0, 2, 12), []); 

  // Animation Refs
  const modeProgress = useRef(0);
  const focusProgress = useRef(0);
  
  // Random motion params
  const { swaySpeed, randomPhase } = useMemo(() => ({
    swaySpeed: 0.5 + Math.random(),
    randomPhase: Math.random() * 10
  }), []);

  useFrame((state, delta) => {
    if (!groupRef.current) return;
    const time = state.clock.getElapsedTime();

    // 1. Tree Mode Transition (Chaos <-> Tree)
    const targetMode = mode === TreeMode.FORMED ? 1 : 0;
    modeProgress.current = THREE.MathUtils.damp(modeProgress.current, targetMode, 1.2, delta);
    const t = modeProgress.current;
    const easedT = 1 - Math.pow(1 - t, 3);
    
    // Calculate base position (Chaos or Tree)
    const basePos = new THREE.Vector3().lerpVectors(chaosPos, treeTargetPos, easedT);
    
    // 2. Focus Transition (Tree/Chaos <-> Focused)
    const isFocused = focusedIndex === index;
    const targetFocus = isFocused ? 1 : 0;
    // Faster transition for focus
    focusProgress.current = THREE.MathUtils.damp(focusProgress.current, targetFocus, 3.0, delta);
    const f = focusProgress.current;
    const easedF = 1 - Math.pow(1 - f, 3); // Cubic ease out

    // Final Position mixing
    // If not focused, we stay at basePos. If focused, we move to focusPos.
    groupRef.current.position.lerpVectors(basePos, focusPos, easedF);

    // 3. Rotation Logic
    if (f > 0.1) {
        // --- FOCUSED BEHAVIOR ---
        // Billboard Effect: Always look at the active camera
        groupRef.current.lookAt(state.camera.position);
        
        // Slight hover tilt (added after lookAt to overlay motion)
        // Note: lookAt resets quaternion, so we apply small rotations manually or via object wrapper if needed.
        // For simplicity, we can't easily rotate AFTER lookAt every frame without being overwritten next frame.
        // Instead, we just let lookAt handle the main orientation. 
        // We can add a child mesh for bobbing if strictly required, but Billboard usually implies stable facing.
        // Let's just add a tiny Z-twist if we really want "life", but purely facing camera is safer for "Vertical to Sight".
        
    } else {
        // --- BACKGROUND BEHAVIOR ---
        // Standard sway
        const tumbleX = time * swaySpeed * 0.5;
        const tumbleY = time * swaySpeed * 0.3;

        const dummy = new THREE.Object3D();
        dummy.position.copy(treeTargetPos);
        dummy.lookAt(treeTargetPos.x * 2, treeTargetPos.y, treeTargetPos.z * 2); 
        dummy.rotateZ(Math.sin(time * swaySpeed + randomPhase) * 0.1); 
        
        const targetQuat = dummy.quaternion;
        const chaosQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(tumbleX, tumbleY, 0));
        
        groupRef.current.quaternion.slerpQuaternions(chaosQuat, targetQuat, easedT);
    }

    // 4. Scale Logic
    // Base scale breathing
    let scale = 1.0 + Math.sin(t * Math.PI + randomPhase) * 0.05;
    
    // Focus scale boost
    if (focusedIndex !== null) {
        if (isFocused) {
            scale = 2.5; 
        } else {
            scale *= 0.8; // Diminish others slightly
        }
    }
    
    const targetScale = isFocused ? 2.5 : (focusedIndex !== null ? 0.8 : scale);
    const currentScale = groupRef.current.scale.x; 
    const finalScale = THREE.MathUtils.lerp(currentScale, targetScale, delta * 5);
    
    groupRef.current.scale.setScalar(finalScale);
  });

  return (
    <group ref={groupRef}>
      {/* Frame */}
      <mesh position={[0, 0, 0]}>
        <boxGeometry args={[1, 1.25, 0.02]} />
        <meshStandardMaterial color="#f8f8f8" roughness={0.4} />
      </mesh>
      {/* Photo */}
      <mesh position={[0, 0.1, 0.011]}>
        <planeGeometry args={[0.85, 0.85]} />
        <meshBasicMaterial map={texture} side={THREE.DoubleSide} />
      </mesh>
      {/* Hook */}
      <mesh position={[0, 0.6, 0]}>
        <torusGeometry args={[0.05, 0.01, 8, 16]} />
        <meshStandardMaterial color="#D4AF37" metalness={1} roughness={0.2} />
      </mesh>
    </group>
  );
};

export const Polaroids: React.FC<PolaroidsProps> = ({ mode, urls, focusedIndex }) => {
  if (!urls || urls.length === 0) return null;

  return (
    <group>
      {urls.map((url, i) => (
        <PolaroidItem 
          key={url} 
          url={url} 
          mode={mode} 
          index={i} 
          total={urls.length} 
          focusedIndex={focusedIndex}
        />
      ))}
    </group>
  );
};