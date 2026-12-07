import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { spawnSync as command } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

export default class Junior {

// the prompt telling the model how to answer, it lives next to this file
#instructions = readFileSync ( new URL ( './instructions.md', import .meta .url ), 'utf8' );

// how long an answer we accept, tunable through the environment
#maxTokens = Number ( process .env [ 'JUNIOR_MAX_TOKENS' ] ) || 32000;

// which API we talk to, claude unless told otherwise
#provider = process .env [ 'JUNIOR_PROVIDER' ] ?? 'claude';

// what every provider throws when the model ran into its output limit
#cutShort = 'Junior: my answer was cut short, give me fewer files!';

// the ranges the user marked for editing, "={#0 ... }="
#marker = /=\{[\s\S]*?\}=/g;

async main ( ... argv ) {

// "--dry-run" prints the outcome instead of writing and committing it
const dryRun = argv .includes ( '--dry-run' );

// the user names the files, we never look at what the repository changed
const files = [ ... new Set ( argv .filter ( entry => entry !== '--dry-run' ) ) ];

if ( files .length === 0 ) {

console .log ( 'Junior: give me files to work on!' );

return;

}

// the repository root, found from wherever inside it we are run
const root = this .#root ();

// we only work on files the repository already tracks
for ( const file of files )
if ( ! this .#tracked ( root, file ) )
throw `Junior: "${ file }" is not in the repository, I give up!`;

// collect the current content of each file the user asked for
const sources = {};

for ( const file of files )
try {

sources [ file ] = readFileSync ( this .#resolve ( root, file ), 'utf8' );

} catch ( error ) {

throw `Junior: I cannot read "${ file }"!\n${ error }`;

}

// the whole files go in as context, but every block gets a number the answer can name
const blocks = {}, context = {};

for ( const [ file, source ] of Object .entries ( sources ) ) {

blocks [ file ] = this .#blocks ( source );
context [ file ] = this .#number ( source, blocks [ file ] );

}

// the payload the model answers to, with a commit template to fill
const input = JSON .stringify ( {

instructions: this .#instructions,
files: context,
commit: `={#1 write a title for your commit }=

${ files .map ( file => `* ${ file }: ={#2 write what you edited in this file }=` ) .join ( '\n' ) }`

} );

let edits, commit;

try {

const response = await this .#ask ( input );

( { edits, commit } = this .#parse ( response ) );

} catch ( error ) {

// a truncated answer already says what went wrong, do not bury it
if ( error === this .#cutShort )
throw error;

throw `Junior: my mind is not working well!\n${ error }`;

}

// the answer only carries edits, the content we write is built here
const outputs = {};

for ( const [ file, edit ] of Object .entries ( edits ) ) {

// the model is not allowed to invent files we never read
if ( ! ( file in sources ) )
throw `Junior: I never read "${ file }", I give up!`;

// a string is the whole file, the escape hatch for edits a block cannot hold
if ( typeof edit === 'string' ) {

outputs [ file ] = edit;

continue;

}

// an object is a list of blocks, and every key has to be a block we sent
for ( const index of Object .keys ( edit ) )
if ( ! /^\d+$/ .test ( index ) || Number ( index ) >= blocks [ file ] .length )
throw `Junior: "${ file }" has no block ${ index }, I give up!`;

outputs [ file ] = this .#splice ( sources [ file ], blocks [ file ], edit );

}

// on a dry run we only show the commit and what every file would become
if ( dryRun ) {

console .log ( commit );

for ( const [ file, output ] of Object .entries ( outputs ) ) {

const edit = edits [ file ];

// a whole file answer can touch anything, so show what it touches
if ( typeof edit === 'string' ) {

console .log ( `* ${ file } (whole file)` );
console .log ( this .#diff ( sources [ file ], output ) );

} else
console .log ( `* ${ file } (blocks ${ Object .keys ( edit ) .join ( ', ' ) })` );

}

return;

}

// write back every file we built, staying inside the repository
const written = [];

for ( const [ file, output ] of Object .entries ( outputs ) ) {

// the model is not allowed to invent files the repository does not track
if ( ! this .#tracked ( root, file ) )
throw `Junior: "${ file }" is not in the repository, I give up!`;

const path = this .#resolve ( root, file );

writeFileSync ( path, output );

written .push ( path );

}

if ( written .length === 0 ) {

console .log ( 'Junior: I had nothing to edit!' );

return;

}

// stage exactly what we wrote, then commit it
this .#git ( [ 'add', '--', ... written ] );
this .#git ( [ 'commit', '-m', commit ] );

};

// where every marked block sits in a file, in the order they appear
#blocks ( source ) {

return [ ... source .matchAll ( this .#marker ) ] .map ( match => ( {

start: match .index,
end: match .index + match [ 0 ] .length,
text: match [ 0 ]

} ) );

};

// the same file with every block numbered, so the answer can name them
#number ( source, blocks ) {

let output = '', last = 0;

blocks .forEach ( ( block, index ) => {

output += source .slice ( last, block .start ) + `={#${ index }` + block .text .slice ( 2 );
last = block .end;

} );

return output + source .slice ( last );

};

// put the returned blocks back where they came from, leaving the rest untouched
#splice ( source, blocks, edit ) {

let output = '', last = 0;

blocks .forEach ( ( block, index ) => {

const replacement = edit [ String ( index ) ];

// a block the model left out keeps what was already there
output += source .slice ( last, block .start ) + ( replacement === undefined ? block .text : replacement );
last = block .end;

} );

return output + source .slice ( last );

};

// what a whole file answer changes, with the untouched head and tail cut away
#diff ( before, after ) {

const old = before .split ( '\n' ), now = after .split ( '\n' );

let head = 0;

while ( head < old .length && head < now .length && old [ head ] === now [ head ] )
head ++;

let tail = 0;

while ( tail < old .length - head && tail < now .length - head
&& old [ old .length - 1 - tail ] === now [ now .length - 1 - tail ] )
tail ++;

const removed = old .slice ( head, old .length - tail ) .map ( line => `  - ${ line }` );
const added = now .slice ( head, now .length - tail ) .map ( line => `  + ${ line }` );

if ( removed .length === 0 && added .length === 0 )
return '  nothing changed';

return [ ... removed, ... added ] .join ( '\n' );

};

// run a git command and hand back its output, throwing on failure
#git ( argv, options = {} ) {

const { status, stdout, stderr } = command ( 'git', argv, options );

if ( status !== 0 )
throw `Junior: "git ${ argv .join ( ' ' ) }" failed!\n${ ( stderr ?? '' ) .toString () }`;

return stdout .toString ();

};

// find the repository root, giving up when we are not inside a working repository
#root () {

let root;

try {

root = this .#git ( [ 'rev-parse', '--show-toplevel' ] ) .trimEnd ();

} catch {

throw 'Junior: this is not a git repository, I give up!';

}

if ( root === '' )
throw 'Junior: this is not a git repository, I give up!';

return root;

};

// ask git whether it tracks the file, anything outside the repository is a no
#tracked ( root, file ) {

let path;

try {

path = this .#resolve ( root, file );

} catch {

return false;

}

const { status } = command ( 'git', [ 'ls-files', '--error-unmatch', '--', path ], { cwd: root } );

return status === 0;

};

// turn a path, given from wherever we are run, into an absolute one, refusing anything outside the repository
#resolve ( root, file ) {

const path = resolve ( process .cwd (), file );
const inside = relative ( root, path );

if ( inside === '' || inside .startsWith ( '..' ) || isAbsolute ( inside ) )
throw `Junior: I refuse to touch "${ file }", it is outside the repository!`;

return path;

};

// pull the JSON object out of the answer and make sure it holds what we need
#parse ( response ) {

// models like to wrap their answer in a code fence
let text = ( response ?? '' ) .trim ()
.replace ( /^```(?:json)?\s*/i, '' )
.replace ( /\s*```$/, '' )
.trim ();

const start = text .indexOf ( '{' );

if ( start === -1 )
throw 'the response holds no JSON object';

// the closing brace has to be the one matching the first, not the last one around
const end = this .#close ( text, start );

if ( end === -1 )
throw `the response is incomplete, it ends with:\n${ this .#tail ( text ) }`;

text = text .slice ( start, end + 1 );

let output;

try {

output = JSON .parse ( text );

} catch {

throw `the response is not valid JSON, it ends with:\n${ this .#tail ( text ) }`;

}

if ( output === null || typeof output !== 'object' )
throw 'the response is not an object';

const { edits, commit } = output;

if ( edits === null || typeof edits !== 'object' )
throw '"edits" is not an object';

// a file comes back either as a whole string or as a list of blocks
for ( const [ file, edit ] of Object .entries ( edits ) ) {

if ( typeof edit === 'string' )
continue;

if ( edit === null || typeof edit !== 'object' )
throw `"edits.${ file }" is neither a string nor an object`;

for ( const [ index, block ] of Object .entries ( edit ) )
if ( typeof block !== 'string' )
throw `"edits.${ file }.${ index }" is not a string`;

}

if ( typeof commit !== 'string' || commit .trim () === '' )
throw '"commit" is not a non-empty string';

return { edits, commit };

};

// walk from the opening brace to the one closing it, ignoring braces inside strings
#close ( text, start ) {

let depth = 0, string = false, escaped = false;

for ( let index = start; index < text .length; index ++ ) {

const character = text [ index ];

if ( string ) {

if ( escaped )
escaped = false;

else if ( character === '\\' )
escaped = true;

else if ( character === '"' )
string = false;

continue;

}

if ( character === '"' )
string = true;

else if ( character === '{' )
depth ++;

else if ( character === '}' && -- depth === 0 )
return index;

}

return -1;

};

// the end of an answer, enough of it to see where it stopped
#tail ( text, length = 200 ) {

return text .length > length ? `…${ text .slice ( - length ) }` : text;

};

// send the payload to the configured provider
#ask ( input ) {

switch ( this .#provider ) {

case 'claude':
return this .claude ( input );

case 'gemini':
return this .gemini ( input );

case 'openAI':
return this .openAI ( input );

default:
throw `Junior: I do not know the provider "${ this .#provider }"!`;

}

};

#anthropic;

// the anthropic client, built once on first use
get #claudeAPI () {

return this .#anthropic ??= new Anthropic ( { apiKey: process .env [ 'ANTHROPIC_API_KEY' ] } );

};

async claude ( content ) {

// stream so the thinking shows up on stderr while we wait
const stream = this .#claudeAPI .messages .stream ( {

max_tokens: this .#maxTokens,
messages: [ {

role: 'user',
content

} ],
model: 'claude-opus-5'

} );

const text = await stream .finalText ();
const message = await stream .finalMessage ();

if ( message ?.stop_reason === 'max_tokens' )
throw this .#cutShort;

return text;

};

#google;

// the google client, built once on first use
get #geminiAPI () {

return this .#google ??= new GoogleGenAI ( {} );

};

async gemini ( contents ) {

const response = await this .#geminiAPI .models .generateContent ( {

model: 'gemini-flash-latest',
contents,
config: { maxOutputTokens: this .#maxTokens }

} );

const [ candidate ] = response ?.candidates ?? [];

if ( candidate ?.finishReason === 'MAX_TOKENS' )
throw this .#cutShort;

return response .text;

};

#open;

// the openAI client, built once on first use
get #openAIAPI () {

return this .#open ??= new OpenAI;

};

async openAI ( input ) {

const response = await this .#openAIAPI .responses .create ( {

model: 'gpt-3.5-turbo',
instructions: this .#instructions,
input,
max_output_tokens: this .#maxTokens

} );

if ( response ?.status === 'incomplete' && response .incomplete_details ?.reason === 'max_output_tokens' )
throw this .#cutShort;

return response .output_text;

};

};
