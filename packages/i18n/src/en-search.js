// @ts-check

/**
 * English Search strings: their own chunk, registered when Search code loads
 * (`@vouch/i18n/search`), so they stay out of the first web download.
 */
export const enSearch = Object.freeze({
  'search.title': 'Find someone',
  'search.intro':
    'Search by first name or use filters. Only people who chose to be found can appear.',
  'search.name.label': 'First name',
  'search.name.hint': 'At least 3 letters',
  'search.filters.title': 'Filters',
  'search.filters.college': 'College',
  'search.filters.year': 'Graduation year',
  'search.filters.course': 'Course',
  'search.filters.ageMin': 'Age from',
  'search.filters.ageMax': 'Age to',
  'search.filters.interests': 'Interests (up to {max})',
  'search.filters.homeState': 'Home state',
  'search.filters.any': 'Any',
  'search.filters.clear': 'Clear filters',
  'search.filters.selected': 'Selected filters',
  'search.filters.remove': 'Remove {filter}',
  'search.submit': 'Search',
  'search.hint.minimum': 'Enter at least 3 letters of a first name, or choose at least 2 filters.',
  'search.results.title': 'Results',
  'search.empty.title': 'No one found',
  'search.empty.body': 'Try another spelling, or fewer filters.',
  'search.more': 'Show more',
  'search.like': 'Like',
  'search.liked': 'Liked',
  'search.matched': 'Matched · Open chat',
  'search.like.hint': 'They are not told unless they like you back.',
  'search.like.failed': 'Could not like right now. Try again.',
  'search.batch': 'Batch of {year}',
  'search.state.disabled': 'Search is not available yet.',
  'search.state.restricted': 'Search is not available for you right now.',
  'search.state.restrictedContact': 'Contact support',
  'search.state.limit': 'You have reached the search limit for now. Please try again later.',
  'search.state.invalid':
    'That search needs a little more. Add letters to the name, or another filter.',
  'search.state.offline': 'You are offline. Check your connection and try again.',
  'search.state.error': 'Something went wrong. Try again.',
  'search.state.incomplete': 'Finish your profile to use Search.',
  'search.state.retry': 'Try again',
  'search.state.loading': 'Searching…',
  'search.state.choose': 'Choose who can find you before you search.',
  'search.state.chooseAction': 'Choose now',
  'search.discover.title': 'Who can find me in Search',
  'search.discover.intro':
    'Choose whether people can find you by your first name and filters. You can change this any time, and it takes effect at once.',
  'search.discover.nobody': 'Nobody',
  'search.discover.nobodyBody': 'You will not appear in anyone’s search.',
  'search.discover.myCollege': 'My college',
  'search.discover.myCollegeBody': 'Verified students of your college can find you.',
  'search.discover.allColleges': 'All colleges',
  'search.discover.allCollegesBody':
    'Verified students of any college can find you, once cross-college search opens.',
  'search.discover.note':
    'Private profiles show only the preview card in Search. People you blocked or passed never find you.',
  'search.discover.choose': 'Choose one to continue.',
  'search.discover.saved': 'Saved.',
  'search.discover.error': 'Could not save. Try again.',
  'search.prompt.title': 'Do you want to be found in Search?',
  'search.prompt.body': 'Search is new. Until you choose, nobody can find you.',
  'search.prompt.later': 'Not now',
});
