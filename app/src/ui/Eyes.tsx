import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import type { Face, Motion } from './eyes';

/** Slow random movement, so the eyes do not stay on the same pixels. */
function useDrift() {
  const [position] = useState(() => new Animated.ValueXY());
  useEffect(() => {
    const move = () =>
      Animated.timing(position, {
        toValue: { x: (Math.random() - 0.5) * 40, y: (Math.random() - 0.5) * 60 },
        duration: 6000,
        useNativeDriver: true,
      }).start();
    move();
    const timer = setInterval(move, 8000);
    return () => clearInterval(timer);
  }, [position]);
  return position;
}

function useBlink(active: boolean) {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (isClosed: boolean) => {
      timer = setTimeout(
        () => {
          setClosed(!isClosed);
          schedule(!isClosed);
        },
        isClosed ? 140 : 2500 + Math.random() * 4000,
      );
    };
    schedule(false);
    return () => clearTimeout(timer);
  }, []);
  return active && closed;
}

const PERIOD: Partial<Record<Motion, number>> = { scan: 500, pulse: 220, sway: 350 };

/** Goes back and forth between -1 and 1 while the motion lasts. */
function useMotion(motion: Motion) {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const duration = PERIOD[motion];
    value.setValue(0);
    if (!duration) return;
    const step = (toValue: number) =>
      Animated.timing(value, {
        toValue,
        duration,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      });
    const animation = Animated.loop(Animated.sequence([step(1), step(-1), step(0)]));
    animation.start();
    return () => animation.stop();
  }, [motion, value]);
  return value;
}

export function Eyes({ face }: { face: Face }) {
  const drift = useDrift();
  const blinking = useBlink(face.motion === 'blink');
  const motion = useMotion(face.motion);
  const range = (size: number) =>
    motion.interpolate({ inputRange: [-1, 1], outputRange: [-size, size] });

  return (
    <Animated.View style={{ transform: drift.getTranslateTransform() }}>
      <Animated.View
        style={[
          styles.eyes,
          face.motion === 'scan' && { transform: [{ translateX: range(40) }] },
          face.motion === 'sway' && { transform: [{ translateX: range(24) }] },
          face.motion === 'pulse' && {
            transform: [
              { scaleY: motion.interpolate({ inputRange: [-1, 1], outputRange: [0.75, 1.15] }) },
            ],
          },
        ]}>
        {face.eyes.map((eye, i) => (
          <View
            key={i}
            style={{
              width: eye.width,
              height: blinking ? 8 : eye.height,
              borderTopLeftRadius: eye.topRadius,
              borderTopRightRadius: eye.topRadius,
              borderBottomLeftRadius: eye.bottomRadius,
              borderBottomRightRadius: eye.bottomRadius,
              backgroundColor: eye.ring ? 'transparent' : eye.color,
              borderColor: eye.color,
              borderWidth: eye.ring,
              transform: [{ rotate: `${eye.tilt}deg` }],
            }}
          />
        ))}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  eyes: { flexDirection: 'row', gap: 48, height: 180, alignItems: 'center' },
});
