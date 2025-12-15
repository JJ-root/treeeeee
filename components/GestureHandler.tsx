import React, { useEffect, useRef, useState } from 'react';
import { TreeMode } from '../types';

interface GestureHandlerProps {
  onModeChange: (mode: TreeMode) => void;
  onRotationChange: (deltaX: number) => void;
  onSummonPhoto: () => void;
  onSwitchPhoto: (direction: number) => void; // -1 for left/prev, 1 for right/next
  onDismissPhoto: () => void;
  isSummoning: boolean;
}

export const GestureHandler: React.FC<GestureHandlerProps> = ({ 
  onModeChange, 
  onRotationChange, 
  onSummonPhoto,
  onSwitchPhoto,
  onDismissPhoto,
  isSummoning
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [active, setActive] = useState(false);
  const activeRef = useRef(false);
  
  const [lastGesture, setLastGesture] = useState<string>('None');
  
  // Hand tracking refs
  const handsRef = useRef<any>(null);
  const cameraRef = useRef<any>(null);
  const prevWristX = useRef<number | null>(null);
  const gestureDebounce = useRef<number>(0);
  const switchDebounce = useRef<number>(0);
  const summonTimer = useRef<number | null>(null);

  // Toggle Camera
  const toggleCamera = () => {
    if (activeRef.current) {
        stopCamera();
    } else {
        startCamera();
    }
  };

  const startCamera = () => {
    setActive(true);
    activeRef.current = true;
    
    if (!window.Hands || !window.Camera) {
        console.error("MediaPipe not loaded");
        return;
    }

    const hands = new window.Hands({
      locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4/${file}`
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    hands.onResults(onResults);
    handsRef.current = hands;

    setTimeout(() => {
        if (videoRef.current) {
            const cam = new window.Camera(videoRef.current, {
                onFrame: async () => {
                    if (videoRef.current && handsRef.current) {
                        try {
                            await handsRef.current.send({ image: videoRef.current });
                        } catch (err) {
                            console.error("MediaPipe processing error:", err);
                        }
                    }
                },
                width: 320,
                height: 240
            });
            cam.start();
            cameraRef.current = cam;
        }
    }, 100);
  };

  const stopCamera = () => {
    setActive(false);
    activeRef.current = false;
    
    if (cameraRef.current) {
        cameraRef.current.stop();
        cameraRef.current = null;
    }
    if (handsRef.current) {
        handsRef.current.close();
        handsRef.current = null;
    }
    setLastGesture('None');
    prevWristX.current = null;
    summonTimer.current = null;
  };

  useEffect(() => {
      return () => {
          if (activeRef.current) stopCamera();
      }
  }, []);

  const onResults = (results: any) => {
    const canvasCtx = canvasRef.current?.getContext('2d');
    if (!canvasRef.current || !canvasCtx) return;

    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    
    const w = canvasRef.current.width;
    const h = canvasRef.current.height;
    const sHeight = results.image.height;
    const sWidth = sHeight; 
    const sx = (results.image.width - sWidth) / 2;

    canvasCtx.drawImage(results.image, sx, 0, sWidth, sHeight, 0, 0, w, h);

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
      const landmarks = results.multiHandLandmarks[0];
      
      window.drawConnectors(canvasCtx, landmarks, window.HAND_CONNECTIONS, { color: '#D4AF37', lineWidth: 3 });
      window.drawLandmarks(canvasCtx, landmarks, { color: '#FEDC56', lineWidth: 2, radius: 3 });

      processGesture(landmarks);
    } else {
        prevWristX.current = null;
        setLastGesture('Tracking...');
        summonTimer.current = null;
    }
    
    canvasCtx.restore();
  };

  const processGesture = (landmarks: any[]) => {
    const now = Date.now();
    const wrist = landmarks[0];
    
    const dist = (p1: any, p2: any) => Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
    const isFingerOpen = (tipIdx: number, pipIdx: number) => dist(landmarks[tipIdx], wrist) > dist(landmarks[pipIdx], wrist) * 1.2;
    
    // Finger States
    const indexOpen = isFingerOpen(8, 6);
    const middleOpen = isFingerOpen(12, 10);
    const ringOpen = isFingerOpen(16, 14);
    const pinkyOpen = isFingerOpen(20, 18);
    const thumbOpen = dist(landmarks[4], landmarks[17]) > dist(landmarks[2], landmarks[17]);

    const openCount = (thumbOpen?1:0) + (indexOpen?1:0) + (middleOpen?1:0) + (ringOpen?1:0) + (pinkyOpen?1:0);

    // V-Gesture Definition: Index & Middle Open, Ring & Pinky Closed.
    const isVGesture = indexOpen && middleOpen && !ringOpen && !pinkyOpen;

    // --- LOGIC: MOVEMENT ---
    const currentWristX = wrist.x;
    let isMoving = false;
    
    if (prevWristX.current !== null) {
        const delta = currentWristX - prevWristX.current;
        isMoving = Math.abs(delta) > 0.005; // Movement threshold

        if (isMoving) {
             const direction = delta > 0 ? 1 : -1; 
             
             if (isVGesture) {
                 // V-SWIPE -> SWITCH PHOTO
                 if (isSummoning && now - switchDebounce.current > 400) {
                     onSwitchPhoto(direction); 
                     setLastGesture(direction > 0 ? 'Next Photo' : 'Prev Photo');
                     switchDebounce.current = now;
                 } else if (!isSummoning) {
                     setLastGesture('V-Swipe (No Photo)');
                 }
                 // Reset static summon timer if moving
                 summonTimer.current = null;

             } else {
                 // NORMAL SWIPE -> ROTATE TREE
                 // Only rotate if NOT holding V gesture to avoid conflict
                 onRotationChange(delta * 15); 
                 setLastGesture(direction > 0 ? 'Rotate Right' : 'Rotate Left');
             }
        }
    }
    prevWristX.current = currentWristX;

    // --- LOGIC: STATIC POSES ---
    
    // 1. SUMMON (Static V for > 0.6s)
    if (isVGesture && !isMoving) {
        if (summonTimer.current === null) {
            summonTimer.current = now;
        } else if (now - summonTimer.current > 600) {
            // Trigger Summon
            if (!isSummoning) {
                onSummonPhoto();
                setLastGesture('V: Summoned!');
                // Prevent re-trigger until gesture broken
                summonTimer.current = now + 2000; 
            }
        } else {
            setLastGesture('Hold V...');
        }
    } else {
        if (!isVGesture) summonTimer.current = null;
    }

    // Debounced Gestures (Mode Switching)
    if (now - gestureDebounce.current > 500) {
        // FIST -> Form Tree
        if (openCount <= 1) {
            onModeChange(TreeMode.FORMED);
            if (isSummoning) onDismissPhoto();
            setLastGesture('FIST: Form');
            gestureDebounce.current = now;
        }
        // PALM -> Chaos
        else if (openCount === 5 && !isVGesture) {
            onModeChange(TreeMode.CHAOS);
            if (isSummoning) onDismissPhoto();
            setLastGesture('PALM: Scatter');
            gestureDebounce.current = now;
        }
    }
  };

  return (
    // Modified Position: bottom-14 right-24 (Moved up from bottom-8)
    <div className="absolute bottom-14 right-24 z-50 flex flex-col items-end pointer-events-auto">
      
      {!active ? (
          <button 
            onClick={toggleCamera}
            className="flex items-center gap-2 px-4 py-3 bg-black/60 backdrop-blur-md border border-luxury-gold/50 rounded-xl hover:bg-luxury-gold/20 transition-all group shadow-lg"
          >
            <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-xs font-display font-bold text-luxury-gold uppercase tracking-wider">
                Enable Gestures
            </span>
          </button>
      ) : (
          <div className="relative rounded-xl overflow-hidden border-2 border-luxury-gold shadow-[0_0_20px_rgba(212,175,55,0.3)] bg-black group">
            <video ref={videoRef} className="hidden" playsInline />
            <canvas 
                ref={canvasRef}
                width={120}
                height={120}
                className="w-28 h-28 block transform -scale-x-100 object-cover" 
            />
            
            <div className="absolute bottom-0 inset-x-0 bg-black/80 backdrop-blur-sm p-1 text-center">
                <span className="text-[9px] font-display text-luxury-gold uppercase tracking-wider block leading-tight">
                    {lastGesture}
                </span>
            </div>

            <button 
                onClick={toggleCamera}
                className="absolute top-1 right-1 p-1 rounded-full bg-black/50 hover:bg-red-900/80 text-white/70 hover:text-white transition-colors opacity-0 group-hover:opacity-100"
            >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                    <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                </svg>
            </button>
          </div>
      )}
    </div>
  );
};