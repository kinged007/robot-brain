import { memo, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { Animated, Easing, LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';

import type { Shot } from './eyes/director';
import type { Area } from './eyes/pose';
import { createRig, Node, Value } from './eyes/rig';
import { BORDERS, Box, shapeBoxes, toneColor } from './eyes/shapes';
import type { createStage } from './eyes/stage';

export const BACKGROUND = '#050507';

type AnimatedValue = Value & { value: Animated.Value };

function animatedValue(initial: number): AnimatedValue {
  const value = new Animated.Value(initial);
  return {
    value,
    set: (to) => value.setValue(to),
    // On the native thread, which starts from the value that is on the screen.
    to: (to, duration, linear, done) =>
      Animated.timing(value, {
        toValue: to,
        duration,
        easing: linear ? Easing.linear : Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }).start(done && (({ finished }) => finished && done())),
  };
}

type Rig = ReturnType<typeof createRig<AnimatedValue>>;

function boxStyle({ x, y, w, h, radii, rotate, border, opacity }: Box, color: string) {
  return {
    position: 'absolute' as const,
    left: x,
    top: y,
    width: w,
    height: h,
    borderTopLeftRadius: radii[0],
    borderTopRightRadius: radii[1],
    borderBottomRightRadius: radii[2],
    borderBottomLeftRadius: radii[3],
    backgroundColor: border ? 'transparent' : color,
    borderColor: color,
    borderWidth: border,
    opacity,
    transform: [{ rotate: `${rotate}deg` }],
  };
}

const scale = (value: Animated.Value, from: number, to: number) =>
  value.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
const degrees = (value: Animated.Value) =>
  value.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '1deg'] });

type DrawnProps = { node: Node<AnimatedValue>; width: number; height: number; color: string };

/** Eyelids are in the background color, over the eye. */
function Block({ node, width, height, color }: DrawnProps) {
  const { spec, values } = node;
  const radius = spec.radius * Math.min(width, height);
  const radiusBottom = spec.radiusBottom * Math.min(width, height);
  const eye = spec.id === 'left' || spec.id === 'right';
  const arch = width * 1.5;
  return (
    <View style={styles.clip}>
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: color,
            borderTopLeftRadius: radius,
            borderTopRightRadius: radius,
            borderBottomLeftRadius: radiusBottom,
            borderBottomRightRadius: radiusBottom,
          },
        ]}
      />
      {eye && (
        <>
          <Animated.View
            style={[
              styles.lid,
              {
                left: -width / 2,
                width: width * 2,
                height: height * 2,
                top: -height * 2 - 2,
                transformOrigin: 'bottom',
                transform: [
                  { translateY: scale(values.lidTop.value, 0, height + 2) },
                  { rotate: degrees(values.angleTop.value) },
                ],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.lid,
              {
                left: spec.arched ? (width - arch) / 2 : -width / 2,
                width: spec.arched ? arch : width * 2,
                height: spec.arched ? arch : height * 2,
                borderRadius: spec.arched ? arch / 2 : 0,
                top: height + 2,
                transformOrigin: 'top',
                transform: [
                  { translateY: scale(values.lidBottom.value, 0, -height - 2) },
                  { rotate: degrees(values.angleBottom.value) },
                ],
              },
            ]}
          />
        </>
      )}
    </View>
  );
}

type PartProps = { node: Node<AnimatedValue>; rig: Rig; area: Area; color: string };

const Drawn = memo(function Drawn({ node, rig, area, color }: PartProps) {
  const { spec, values } = node;
  const unit = Math.min(area.width, area.height);
  const width = spec.w * unit;
  const height = spec.h * unit;
  const paint = toneColor(spec.tone, color);
  const eye = spec.id === 'left' || spec.id === 'right';
  // The lights in the eyes go out when they shut.
  const light = /^(glint|dot)/.test(spec.id);
  const open = scale(rig.shut.value, 1, 0.08);
  const along = (value: Animated.Value, gaze: Animated.Value, place: Animated.Value, size: number) =>
    Animated.add(
      spec.loose
        ? scale(value, 0, unit)
        : Animated.add(value, gaze).interpolate({ inputRange: [0, 1], outputRange: [0, unit] }),
      scale(place, 0, size / 2),
    );
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: (area.width - width) / 2,
        top: (area.height - height) / 2,
        width,
        height,
        opacity: light
          ? Animated.multiply(values.opacity.value, scale(rig.shut.value, 1, 0))
          : values.opacity.value,
        transform: [
          { translateX: along(values.x.value, rig.gaze.x.value, values.px.value, area.width) },
          { translateY: along(values.y.value, rig.gaze.y.value, values.py.value, area.height) },
          { rotate: degrees(values.tilt.value) },
          { scaleX: values.sx.value },
          { scaleY: eye ? Animated.multiply(values.sy.value, open) : values.sy.value },
        ],
      }}>
      {spec.shape === 'block' && (
        <Block node={node} width={width} height={height} color={paint} />
      )}
      {spec.shape === 'text' && (
        <Text
          allowFontScaling={false}
          style={[styles.text, { color: paint, fontSize: height * 0.85, lineHeight: height }]}>
          {spec.text}
        </Text>
      )}
      {shapeBoxes(spec.shape, width, height).map((box, i) => (
        <View key={i} style={boxStyle(box, paint)} />
      ))}
    </Animated.View>
  );
});

type Stage = ReturnType<typeof createStage>;

/** Renders only when the parts change, so looking and blinking cost no React render. */
export const Eyes = memo(function Eyes({ stage, color }: { stage: Stage; color: string }) {
  const [area, setArea] = useState<Area | null>(null);
  const [rig] = useState(() => createRig(animatedValue));
  const nodes = useSyncExternalStore(rig.subscribe, rig.nodes);

  useLayoutEffect(() => {
    const apply = () => rig.apply(stage.get());
    apply();
    return stage.subscribe(apply);
  }, [rig, stage]);

  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
    setArea({ width: layout.width, height: layout.height });

  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {area &&
        area.width > 0 &&
        area.height > 0 &&
        nodes.map((node) => (
          <Drawn key={node.key} node={node} rig={rig} area={area} color={color} />
        ))}
      {/* Opacity on the parent would let the eyes show through their lids on Android. */}
      <Animated.View style={[styles.veil, { opacity: rig.veil.value }]} pointerEvents="none" />
    </View>
  );
});

export function Border({ kind, color }: { kind: Shot['border']; color: string }) {
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!kind) return;
    const { low, ms } = BORDERS[kind];
    const step = (toValue: number) =>
      Animated.timing(opacity, { toValue, duration: ms, useNativeDriver: true });
    const animation = Animated.loop(Animated.sequence([step(low), step(1)]));
    animation.start();
    return () => {
      animation.stop();
      opacity.setValue(1);
    };
  }, [kind, opacity]);

  if (!kind) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="none">
      {BORDERS[kind].layers.map((layer) => (
        <View
          key={layer.width}
          style={[
            styles.border,
            { borderColor: color, borderWidth: layer.width, opacity: layer.opacity },
          ]}
        />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { flex: 1, overflow: 'hidden' },
  lid: { position: 'absolute', backgroundColor: BACKGROUND },
  veil: { ...StyleSheet.absoluteFill, backgroundColor: BACKGROUND },
  text: { fontWeight: 'bold', textAlign: 'center', includeFontPadding: false },
  border: { ...StyleSheet.absoluteFill, borderRadius: 28 },
});
