export const indian=['Hindi','Punjabi','Bhojpuri','Qawwali','Urdu','Tamil','Telugu','Malayalam','Kannada','Bengali','Marathi','Gujarati','Haryanvi']
export const languages=['Spanish','English',...indian,'Instrumental','Other']

// Suggestions only. Explicit folder labels and user corrections take precedence.
export function languageOf(name){
  const title=name.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ')
  const named=languages.find(l=>l!=='Other'&&` ${title} `.includes(` ${l.toLowerCase()} `))
  if(named)return named
  if(/qawwal|qwali|kawali|nusrat fateh|rashke qamar|bhar do joli|tajdar e haram|kun faya kun|arziyan|sanu ek pal/.test(title))return 'Qawwali'
  if(/khesari|pawan singh|chhalakata hamro|nun roti|palang sagwan/.test(title))return 'Bhojpuri'
  if(/diljit|karan aujla|guru randhawa|sidhu moose|ap dhillon|angreji beat|brown munde|chal mera putt|hulara|kaali activa|lethal jatti|panjabi mc|tunak tunak|jazzy b|wakhra swag|oh ho ho ho|sauda khara|proper patola/.test(title))return 'Punjabi'
  if(/bollywood|abhi toh party|chaiyya|ek do teen|badri ki|badtameez|disco dancer|ghungroo|hum kisise|jumma chumma|kaalia|kar gayi|khaike|mere sapno|namak halaal|nazia hassan|piya tu|london thumakda|aankh marey|breakup song|kala chashma|yaar bina|aaj kal tere|asha bhosle|choli ke|dum maro|hare rama|hari om|kanta laga|meri umar|sara zamana|tamma tamma|yeh mera dil|mehbooba|kishore kumar/.test(title))return 'Hindi'
  if(/reggaeton|cumbia|bronco|control machete|daddy yankee|taki taki|don omar|bailando|cafe tac|grupo firme|grupo canaveral|j balvin|karol g|la bamba|los angeles azules|los tigres|los tucanes|despacito|maluma|nunca es suficiente|selena |chantaje|la tortura|espinas el rosal|bad bunny|ella baila|la chona|rosalia/.test(title))return 'Spanish'
  if(/abba |avicii|bee gees|beyonce|britney spears|calvin harris|on on feat|daft punk|don t stop til|dua lipa|earth wind|ed sheeran|fifth harmony|jennifer lopez|katy perry|lady gaga|lmfao|major lazer|mark ronson|michael jackson|pitbull|rihanna|sabrina carpenter|shakira|sia cheap|swedish house|taylor swift|black eyed peas|the weeknd|tyla|usher|whitney houston|zara larsson|david guetta|flo rida|madonna|sean paul|la la la energetic/.test(title))return 'English'
  return 'Other'
}

export function eligible(track,selected){
  return track.duration>=8&&(!selected.length||selected.includes(track.language||'Instrumental'))
}
