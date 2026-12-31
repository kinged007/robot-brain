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
  ['Hey Robert, turn left', 'turn left'],
  ['Hey Rob, turn left', 'turn left'],
  ['Hey Rowboat, turn left', 'turn left'],
  ['Hey Robbie, turn left', 'turn left'],
  ['Hey Roblox, turn left', 'turn left'],
  ['Hey Roberto, stop', 'stop'],
  ['I think he got it', null],
  ['He Robert, stop', 'stop'],
  ['Hey there, turn left', null],
  ['Hey Bob, turn left', null],
  ['Hey Ruben, dinner is ready', null],
  ['Thank you', null],
  ['Robert, turn left', null],
])('%s', (transcript, command) => {
  expect(afterWakePhrase(transcript, 'hey robot')).toBe(command);
});

test('matches other phrases', () => {
  expect(afterWakePhrase('OK, robot: go', 'okay robot')).toBe('go');
  expect(afterWakePhrase('High robot go', 'hi robot')).toBe('go');
});

test('a short name is not matched by two changed letters', () => {
  expect(afterWakePhrase('Hey box, go', 'hey max')).toBeNull();
  expect(afterWakePhrase('Hey mat, go', 'hey max')).toBe('go');
});

test.each([
  ['hey computer', 'Hey computer, turn left', 'turn left'],
  ['hey computer', 'Hey commuter, turn left', 'turn left'],
  ['hey computer', 'Computer, turn left', 'turn left'],
  ['hey computer', 'Hey compute, turn left', 'turn left'],
  ['hey computer', 'The computer is slow', null],
  ['hey computer', 'My computer is broken.', null],
  ['hey computer', 'Hey, come here', null],
  ['hey computer', 'The computer is slow. Computer, stop', 'stop'],
  ['hey jarvis', 'Hey Jarvis, turn left', 'turn left'],
  ['hey jarvis', 'Hey Travis, turn left', 'turn left'],
  ['hey jarvis', 'Hey Jervis, turn left', 'turn left'],
  ['hey jarvis', 'Travis is late', null],
  ['hey jarvis', 'The service is slow', null],
])('%s: %s', (phrase, transcript, command) => {
  expect(afterWakePhrase(transcript, phrase)).toBe(command);
});
