import * as React from 'react';
import renderer from 'react-test-renderer';
import {StyleSheet, Text} from 'react-native';

import {ThemedText} from '../ThemedText';

it(`renders correctly`, () => {
  const tree = renderer
    .create(<ThemedText>Snapshot test!</ThemedText>)
    .toJSON();

  expect(tree).toMatchSnapshot();
});

// useThemeColor intentionally uses the dark palette on this client.
it('uses the dark color override rather than the light override', () => {
  const tree = renderer.create(
    <ThemedText lightColor="#123456" darkColor="#abcdef">Theme override</ThemedText>
  );
  expect(StyleSheet.flatten(tree.root.findByType(Text).props.style).color).toBe('#abcdef');
});
