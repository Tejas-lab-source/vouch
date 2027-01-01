// @ts-check

/**
 * Phase 33 (Stage 3): tap-to-use answers for each prompt, in catalog order (prompt 1 first).
 * English only, like the prompt questions themselves (owner decision D2). Each is 10–200
 * characters, so it passes the same checks as a typed answer; the person can still edit it or
 * write their own. They say nothing about anyone else and hold no personal details.
 */
export const PROMPT_ANSWERS = Object.freeze([
  [
    'Late breakfast, a long walk and an early night.',
    'Cricket with friends, then chai.',
    'Catching up on sleep and a good series.',
  ],
  [
    'Good food and honest conversation.',
    'Remembering the small things.',
    'Making me laugh when I am stressed.',
  ],
  [
    'I can cook a proper three-course meal.',
    'I have never missed a morning class.',
    'I learnt to swim only last year.',
  ],
  [
    'Maggi at 2 am, no question.',
    'Rajma chawal, just like home.',
    'Hot parathas with lots of butter.',
  ],
  [
    'A road trip to the mountains with friends.',
    'A quiet week by the sea in Goa.',
    'My first solo trip, by train.',
  ],
  [
    'Remembering song lyrics.',
    'Finding the cheapest good food nearby.',
    'Parallel parking on the first try.',
  ],
  [
    'I can juggle, I hate chocolate, I have run a marathon.',
    'I speak three languages, I love spicy food, I can sing.',
    'I have met a celebrity, I can cook, I love exams.',
  ],
  ['Samosa and cutting chai.', 'Cold coffee and a sandwich.', 'Whatever has the shortest queue.'],
  ['Anything by Arijit Singh.', 'An old Kishore Kumar classic.', 'Whatever is on my gym playlist.'],
  [
    'A meme my friend sent at midnight.',
    'My own joke, honestly.',
    'A dog chasing its tail on campus.',
  ],
  ['Are kind to waiters.', 'Can laugh at themselves.', 'Love long conversations.'],
  [
    'Pineapple belongs on pizza.',
    'Winter is better than summer.',
    'Morning classes are not that bad.',
  ],
  ['How to play the guitar.', 'A new language, slowly.', 'How to cook without burning things.'],
  ['A good cup of chai.', 'A message from an old friend.', 'Finding a free seat in the library.'],
  ['Coffee and a walk around campus.', 'A street food tour.', 'A quiet café and a long chat.'],
  [
    'Is kind and curious.',
    'Loves food as much as I do.',
    'Can make plans and also be spontaneous.',
  ],
  ['3 Idiots, every single time.', 'Zindagi Na Milegi Dobara.', 'Any Pixar movie.'],
  [
    'Always keep instant noodles and a kettle.',
    'Make friends with the mess staff.',
    'Carry earplugs everywhere.',
  ],
  [
    'Outdoors, on a trek or a long walk.',
    'At a café with a book.',
    'Playing football with friends.',
  ],
  ['I always reply to messages.', 'I listen more than I talk.', 'I remember birthdays.'],
  ['Pottery, with my own hands.', 'Rock climbing, indoors first.', 'Learning to dance properly.'],
  [
    'Sapiens changed how I see things.',
    'The Alchemist, surprisingly.',
    'Atomic Habits, it really works.',
  ],
  ['Quality time, no phones.', 'Words of encouragement.', 'Sharing food, always.'],
  ['A midnight food run.', 'A last-minute trip.', 'One more episode, always.'],
  [
    'Booked a trip the night before.',
    'Joined a dance battle on stage.',
    'Took a random train to a new city.',
  ],
  [
    'Calm on the outside, panicking inside.',
    'Notes ready a week early.',
    'Living on coffee and hope.',
  ],
  ['Ladakh, on a bike.', 'Kerala in the monsoon.', 'Somewhere with snow.'],
  ['Memes at the right moment.', 'Plans that actually happen.', 'Food recommendations.'],
  [
    'Something where I build things.',
    'Running my own café one day.',
    'Still figuring it out, and that is fine.',
  ],
  [
    'The best street food in my city.',
    'My playlist for every mood.',
    'Why I changed my mind about my course.',
  ],
]);

/**
 * The tap-to-use answers for one prompt (catalog id, from 1). Empty for an unknown id.
 * @param {number} promptId
 * @returns {readonly string[]}
 */
export function promptAnswers(promptId) {
  return PROMPT_ANSWERS.at(promptId - 1) ?? [];
}
