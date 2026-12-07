#!/usr/bin/env node

import Junior from '@faddymichel/junior';

try {

await new Junior ( ) .main ( ... process .argv .slice ( 2 ) );

} catch ( error ) {

process .exitCode = -1;

console .error ( error );

}
