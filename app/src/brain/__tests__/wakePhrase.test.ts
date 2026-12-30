import { afterWakePhrase } from '../wakePhrase';

test.each([
  ['Hey, Robot! Turn around.', 'Turn around.'],
  ['hey robots turn around', 'turn around'],
  ['A robot, turn around', 'turn around'],
  ['Eh, robot. Turn around', 'Turn around'],
  ['Heyrobot turn around', 'turn around'],
  ['Hey ro bot, turn around', 'turn around'],
  ['I can see a chair. Hey robot, turn around', 'turn around'],
  ["I'm a robot. Hey robot, turn around", 'turn around'],
  ['Hey robot, hey robot, turn around', 'turn around'],
  ['Robot, turn around', 'turn around'],
  ['Hey robot, what is a robot?', 'what is a robot?'],
  ['Please tell the other robot to wait', 'Please tell the other robot to wait'],
  ['What is a robot?', 'What is a robot?'],
  ['Can a robot dance?', 'Can a robot dance?'],
  ['Okay. A robot, dance', 'dance'],
  ['Hey, robot.', ''],
  ['Turn around', null],
  ['Hey Robert, turn around', null],
])('%s', (transcript, command) => {
  expect(afterWakePhrase(transcript, 'hey robot')).toBe(command);
});

test('matches other phrases', () => {
  expect(afterWakePhrase('OK, robot: go', 'okay robot')).toBe('go');
  expect(afterWakePhrase('High robot go', 'hi robot')).toBe('go');
});
