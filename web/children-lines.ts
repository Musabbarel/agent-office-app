// What the children and those they talk to say. `{p}` is what a child calls its parent.
export const LINES = {
  general: [
    'Ooh, what\'s this?', 'I\'m hungry.', 'Why is it so quiet?', 'Look, I\'m working!', 'I like it here.', 'This office is big.',
    'I want a desk too.', 'La la la...', 'Where do the stairs go?', 'I found a crumb.', 'When I grow up, I\'ll code too.',
  ],
  parent: [
    '{p}, what are you doing?', '{p}, are we done yet?', 'I drew you a picture.', '{p}, can we play?', 'Can I help, {p}?',
    '{p}, look at my shoe!', 'Are you busy, {p}?', 'What\'s for dinner, {p}?', '{p}, watch me!',
  ],
  screen: ['Is that a computer?', 'Can I press a button?', 'So many words...', 'What does that line do?', 'Is it a game?', 'The letters are moving!'],
  visit: ['Hello!', 'Hi! What are you coding?', 'Is that a bug?', 'Do you like your chair?', 'Can I sit with you?', 'What\'s your job?', 'I\'m visiting today!'],
  fire: ['{p}, you\'re on fire!', 'It smells warm here.', 'Should I get some water?', 'So hot! So fast!', 'Your desk is smoking!'],
  waiting: ['Someone should answer you.', 'Who are you waiting for?', 'You have a question?', 'Shall I call someone?', 'I can answer! Is it yes?'],
  answer: ['In a minute, sweetie.', 'Almost done!', 'Good question.', 'Stay close, okay?', 'I love your picture.', 'Just one more test.', 'Not now, little one.', 'You\'re a great helper.'],
  answerVisit: ['Hi there!', 'A very small bug.', 'Say hi to your folks.', 'I\'m fixing things.', 'Nice to meet you!', 'You may watch.'],
  answerFire: ['I\'m on a roll!', 'Don\'t touch, it\'s hot!', 'Busy, busy, busy!'],
  answerWaiting: ['I hope they come soon.', 'You\'re right, you know.', 'Still waiting...'],
  chase: ['Kitty! Come back!', 'Wait for me!', 'Got you! Almost.'],
  pet: ['So soft.', 'Good kitty.', 'Shh, don\'t wake up.', 'Do you like that?'],
  mascot: ['Little one, wait!', 'You\'re fast!'],
  hop: ['Hop! Hop!', 'Jump with me!', 'Higher!'],
  flee: ['It\'s coming! Run!', 'Too big! Too big!'],
  cheer: ['It\'s HUGE!', 'Go, giant, go!', 'Can we keep it?'],
  rack: ['So many lights!', 'Is it humming to me?', 'Don\'t blink, lights.'],
  trophies: ['Shiny cups!', 'I want a prize too.'],
  board: ['Lots of little boxes.', 'Who does all that?'],
  sofa: ['Is it nap time?', 'Break time! Yay!', 'So bouncy!'],
  rug: ['My rug now.', 'The floor is comfy.', 'I\'m playing here.'],
  tag: ['You\'re it!', 'Got you!', 'Tag!'],
  caught: ['No fair!', 'Aww!', 'I\'ll get you back!'],
} as const;

/** Small talks of two, spoken in turn. */
export const TALKS: readonly (readonly string[])[] = [
  ['My {p} writes tests.', 'Mine is on fire.', 'Cool!'],
  ['Do you like cats?', 'I like the orange one.', 'Me too!'],
  ['My {p} fixes bugs.', 'Are they big bugs?', 'Huge. Like a sofa.', 'Wow.'],
  ['I want to be a robot.', 'Robots don\'t eat cake.', 'Never mind.'],
  ['This rug is a boat.', 'Then the floor is the sea.', 'Don\'t fall in!'],
];
