// Where a maturity question applies (docs/maturity.md): regular expressions over the lines of a file, one profile per language. They
// find candidates; they decide nothing. A reviewer classifies each one, and ppc decides the level. The JavaScript and Python patterns come
// from the spike (2026-12-13), where they found every planted defect; they also miss what goes through a wrapper they do not know, which
// is why coverage is reported as "candidates classified" and never as "the file is safe". Pure: text in, candidates out.
import { createHash } from 'node:crypto';

// a SELECT whose text up to the next quote has no LIMIT; a SQL write in upper case, so `updateTask(` is not one
const SELECT_UNBOUNDED = /SELECT\b(?![^'"`]*\bLIMIT\b)[^'"`]*\bFROM\b/i;
const SQL_WRITE = /\b(INSERT INTO|UPDATE \w+ SET|DELETE FROM)\b/;

// How a language writes comments: `full` is a line that is only a comment, `trailing` the comment at the end of a line of code.
const SLASH = { full: /^\s*(\/\/|\*|\/\*)/, trailing: /\s+\/\/.*$/ };
const HASH = { full: /^\s*#/, trailing: /\s+#.*$/ };
const HASH_INTERP = { full: /^\s*#/, trailing: /\s+#(?!\{).*$/ }; // `#{x}` in a string is interpolation, not a comment

// a hardcoded value named like a secret, with an optional type between the name and the `=` (`API_TOKEN: &str = "…"`)
const SECRET = /(api[_-]?key|secret|password|passwd|token)\w*['"]?\s*(:\s*[&\w<>' ]+\s*)?(:=|=>|[:=])\s*['"`][A-Za-z0-9_\-./+]{12,}['"`]/i;

/**
 * A language: the extensions it is read in, its comments, the patterns of each criterion, and the writes that make a multi-step write
 * (`M-ATOMIC`) when two of them are close.
 */
const PROFILES = [
  {
    id: 'js',
    exts: ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'],
    comment: SLASH,
    rules: {
      'M-IN': [/\breq(uest)?\.(body|query|params)\b/, /\bprocess\.argv\b/, /\bsearchParams\.get\(/],
      'M-SQL': [/\b(query|exec|prepare|run|all|get|execute|raw)\(\s*`[^`]*\$\{/, /\b(query|exec|prepare|execute|raw)\([^)]*['"`]\s*\+/],
      'M-CMD': [/\bchild_process\b/, /\b(execSync|spawnSync|spawn|execFileSync|execFile)\(/],
      'M-HTML': [/\.(innerHTML|outerHTML)\s*=(?!\s*(''|""|``)\s*;?\s*$)/, /\binsertAdjacentHTML\(/, /\bdangerouslySetInnerHTML\b/, /\bdocument\.write\(/],
      'M-PATH': [/\b(readFile|readFileSync|createReadStream|writeFile|writeFileSync|unlink|unlinkSync|sendFile)\([^)]*\b(req|request|params|query|body|argv)\b/],
      'M-SECRET': [/(api[_-]?key|secret|password|passwd|token)\w*['"]?\s*[:=]\s*['"][A-Za-z0-9_\-./+]{12,}['"]/i],
      'M-FAIL': [/\bJSON\.parse\(/, /\b(readFileSync|writeFileSync|readFile|writeFile|renameSync|unlinkSync)\(/, /\.prepare\(/],
      'M-REMOTE': [/\bfetch\(/, /\baxios\b/, /\bhttps?\.(get|request)\(/],
      'M-BOUND': [SELECT_UNBOUNDED, /\.findMany\(\s*\)/],
    },
    writes: [/\b(writeFileSync|writeFile|renameSync|unlinkSync)\(/, SQL_WRITE],
  },
  {
    id: 'py',
    exts: ['.py'],
    comment: HASH,
    rules: {
      'M-IN': [/\brequest\.(json|args|form|body|get_json|files)\b/, /\bsys\.argv\b/, /\binput\(/, /@\w+\.tool\b/],
      'M-SQL': [/\.execute\(\s*f['"]/, /\.execute\([^)]*\.format\(/, /\.execute\([^)]*['"]\s*(\+|%)/],
      'M-CMD': [/\bsubprocess\b/, /\bos\.(system|popen)\(/, /\bshell\s*=\s*True\b/],
      'M-HTML': [/\bMarkup\(/, /\|\s*safe\b/],
      'M-PATH': [/\b(open|send_file)\([^)]*\b(request|argv)\b/],
      'M-SECRET': [/(api[_-]?key|secret|password|passwd|token)\w*\s*[:=]\s*['"][A-Za-z0-9_\-./+]{12,}['"]/i],
      'M-FAIL': [/\bjson\.loads?\(/, /\bopen\(/, /\.(read_text|write_text|read_bytes|write_bytes)\(/, /\.execute\(/],
      'M-REMOTE': [/\brequests\.(get|post|put|patch|delete|request)\(/, /\bhttpx\./, /\burllib\.request\b/],
      'M-BOUND': [SELECT_UNBOUNDED, /\.fetchall\(\)/, /\.(glob|rglob|iterdir)\(/, /\bos\.listdir\(/],
    },
    writes: [/\.(write_text|write_bytes|unlink)\(/, /\bos\.(replace|rename|remove)\(/, SQL_WRITE],
  },
  // The profiles below are not from the spike: each is tested on a synthetic fixture (test/maturity-detect.test.mjs), not measured.
  {
    id: 'go',
    exts: ['.go'],
    comment: SLASH,
    rules: {
      'M-IN': [/\br\.(URL\.Query\(\)|FormValue\(|PostFormValue\(|Body\b)/, /\bos\.Args\b/, /\bc\.(Query|Param|PostForm|ShouldBind\w*|Bind\w*)\(/],
      'M-SQL': [/\.(Query|QueryRow|Exec|QueryContext|QueryRowContext|ExecContext)\([^)]*(fmt\.Sprintf|"\s*\+)/, /\bfmt\.Sprintf\(\s*"(SELECT|INSERT|UPDATE|DELETE)\b/i],
      'M-CMD': [/\bexec\.Command(Context)?\(/, /"os\/exec"/],
      'M-HTML': [/\btemplate\.(HTML|JS)\(/, /"text\/template"/],
      'M-PATH': [/\b(os\.(Open|ReadFile|WriteFile|Create|Remove)|http\.ServeFile)\([^)]*\b(r\.(URL|FormValue|PostFormValue)|os\.Args|c\.(Param|Query))/],
      'M-SECRET': [SECRET],
      'M-FAIL': [/\bjson\.(Unmarshal|NewDecoder)\b/, /\bos\.(Open|ReadFile|WriteFile|Create|Rename|Remove)\(/, /,\s*_\s*:?=/, /^\s*_\s*=\s*\w/,
        /\.(Exec|Query|QueryRow|Prepare)(Context)?\(\s*(ctx,\s*)?["`\w]/],
      'M-REMOTE': [/\bhttp\.(Get|Post|Head|PostForm|NewRequest\w*)\(/, /\bhttp\.(DefaultClient\b|Client\s*\{)/, /\bgrpc\.(Dial|NewClient)\w*\(/],
      'M-BOUND': [SELECT_UNBOUNDED, /\bos\.ReadDir\(/, /\bio\.ReadAll\(/, /\bfilepath\.(Walk|WalkDir|Glob)\(/],
    },
    writes: [/\bos\.(WriteFile|Rename|Remove|RemoveAll)\(/, SQL_WRITE],
  },
  {
    id: 'rust',
    exts: ['.rs'],
    comment: SLASH,
    rules: {
      'M-IN': [/\benv::args\(/, /\b(web::)?(Json|Query|Path|Form)</, /\bstdin\(\)/],
      'M-SQL': [/\b(query|execute|query_as|prepare)\w*\(\s*&?format!\(/, /\bformat!\(\s*"(SELECT|INSERT|UPDATE|DELETE)\b/i],
      'M-CMD': [/\bCommand::new\(/],
      'M-HTML': [/\b(PreEscaped|Html)\(/, /\|\s*safe\b/],
      'M-PATH': [/\b(fs::(read|read_to_string|write|remove_file)|File::(open|create))\([^)]*\b(req|request|args|query|params)\b/],
      'M-SECRET': [SECRET],
      'M-FAIL': [/\.unwrap\(\)/, /\.expect\(/, /\bserde_json::from_\w+\(/, /\bfs::\w+\(/, /\bFile::(open|create)\(/, /^\s*let\s+_\s*=/],
      'M-REMOTE': [/\breqwest\b/, /\bhyper::Client\b/, /\bureq::(get|post|put|delete|request)\b/, /\bTcpStream::connect\(/],
      'M-BOUND': [SELECT_UNBOUNDED, /\bfs::read_dir\(/, /\.read_to_(end|string)\(/, /\.fetch_all\(/],
    },
    writes: [/\bfs::(write|rename|remove_file)\(/, SQL_WRITE],
  },
  {
    id: 'jvm',
    exts: ['.java', '.kt', '.kts', '.scala', '.groovy'],
    comment: SLASH,
    rules: {
      'M-IN': [/\b(request|req)\.(getParameter|getHeader|getInputStream|getReader|queryParam|pathParam)\b/,
        /@(RequestParam|RequestBody|PathVariable|QueryParam|PathParam|FormParam)\b/, /\bargs\[\d+\]/, /\bSystem\.in\b/, /\breadLine\(\)/],
      'M-SQL': [/\.(executeQuery|executeUpdate|execute|prepareStatement|createQuery|createNativeQuery|query\w*|update)\([^)]*"\s*\+/,
        /\.(execute\w*|prepareStatement|create\w*Query|query\w*|update)\(\s*s?"[^"]*\$\{?\w/, /\bString\.format\(\s*"(SELECT|INSERT|UPDATE|DELETE)\b/i],
      'M-CMD': [/\bRuntime\.getRuntime\(\)\.exec\(/, /\bProcessBuilder\(/],
      'M-HTML': [/\bth:utext\b/, /\bHtml\.fromHtml\(/, /\bgetWriter\(\)\.(print|println|write)\(/],
      'M-PATH': [/\b(new File|Paths\.get|Path\.of|Files\.\w+|File)\([^)]*\b(request|req|getParameter|args|param)\b/],
      'M-SECRET': [SECRET],
      'M-FAIL': [/\bcatch\s*\([^)]*\)\s*\{\s*\}/, /\b(Files\.\w+|new File(Input|Output)Stream|new FileReader|new FileWriter)\(/,
        /\.(readValue|fromJson|decodeFromString)\(/, /\.(executeQuery|executeUpdate)\(/],
      'M-REMOTE': [/\bHttpClient\b/, /\bHttpURLConnection\b|\.openConnection\(/, /\b(RestTemplate|WebClient|OkHttpClient|Retrofit)\b/],
      'M-BOUND': [SELECT_UNBOUNDED, /\.findAll\(\s*\)/, /\bFiles\.(readAllLines|readAllBytes|readString|list|walk)\(/, /\.listFiles\(/],
    },
    writes: [/\bFiles\.(write|writeString|move|delete|copy)\(/, /\.(save|saveAll|persist|merge|deleteById)\(/, /\.executeUpdate\(/, SQL_WRITE],
  },
  {
    id: 'cs',
    exts: ['.cs'],
    comment: SLASH,
    rules: {
      'M-IN': [/\bRequest\.(Query|Form|Body|Headers|Cookies)\b/, /\[(FromBody|FromQuery|FromRoute|FromForm|FromHeader)\]/, /\bConsole\.ReadLine\(/,
        /\bargs\[\d+\]/, /\bGetCommandLineArgs\(/],
      'M-SQL': [/\b(SqlCommand|ExecuteSqlRaw\w*|FromSqlRaw|SqlQueryRaw|CommandText)\b[^;]*(\$@?"|"\s*\+|string\.Format\()/,
        /\bstring\.Format\(\s*"(SELECT|INSERT|UPDATE|DELETE)\b/i],
      'M-CMD': [/\bProcess\.Start\(/, /\bProcessStartInfo\b/],
      'M-HTML': [/\bHtml\.Raw\(/, /\bHtmlString\(/, /\(MarkupString\)/],
      'M-PATH': [/\b(File\.\w+|new FileStream|PhysicalFile|Path\.Combine)\([^)]*\b(Request|request|args|query|form)\b/],
      'M-SECRET': [SECRET],
      'M-FAIL': [/\bcatch\s*(\([^)]*\))?\s*\{\s*\}/, /\bFile\.(Read|Write|Open|Move|Delete|Copy|Replace)\w*\(/,
        /\bJsonSerializer\.Deserialize\b|\bJsonConvert\.DeserializeObject\b/, /\.(ExecuteNonQuery|ExecuteReader|ExecuteScalar|SaveChanges)\w*\(/],
      'M-REMOTE': [/\bnew HttpClient\(/, /\.(Get|Post|Put|Delete|Send|GetString|GetFromJson|PostAsJson|PutAsJson)Async\(/],
      'M-BOUND': [SELECT_UNBOUNDED, /\.ToList(Async)?\(\s*\)/, /\bDirectory\.(GetFiles|EnumerateFiles|GetDirectories)\(/, /\bFile\.ReadAll(Text|Lines|Bytes)\b/],
    },
    writes: [/\bFile\.(Write\w*|Move|Delete|Copy|Replace)\(/, /\.SaveChanges(Async)?\(/, /\.ExecuteNonQuery\w*\(/, SQL_WRITE],
  },
  {
    id: 'ruby',
    exts: ['.rb', '.rake'],
    comment: HASH_INTERP,
    rules: {
      'M-IN': [/\bparams\[/, /\bparams\.(require|permit|fetch)\b/, /\bARGV\b/, /(?<![.\w])gets\b/, /\brequest\.(body|params|query_string)\b/],
      'M-SQL': [/\.(where|find_by_sql|execute|exec_query|select_all|select_value|order|group|having|joins|pluck|query|exec|from)\(?\s*"[^"]*#\{/,
        /\.(where|execute|find_by_sql|exec_query|query)\([^)]*["']\s*\+/],
      'M-CMD': [/(?<![\w])`[^`]+`/, /(?<![.\w])(system|exec|spawn)\s*\(/, /%x[({[]/, /\bOpen3\./, /\bIO\.popen\b/],
      'M-HTML': [/\.html_safe\b/, /(?<![.\w])raw(\(|\s+(?!=)\S)/, /<%==/],
      'M-PATH': [/\b(File\.(read|open|write|delete|readlines)|send_file|IO\.read|Pathname\.new)\(?[^)]*\b(params|ARGV|request)\b/],
      'M-SECRET': [SECRET],
      'M-FAIL': [/\bJSON\.parse\b/, /\bFile\.(read|write|open|readlines|delete|rename)\b/, /\bIO\.read\b/, /\.(save|update|destroy)(?![!?\w])/,
        /\brescue\s+nil\b/, /\brescue\s*$/],
      'M-REMOTE': [/\bNet::HTTP\b/, /\b(HTTParty|Faraday|RestClient)\b/, /\bURI\.open\b/, /\bHTTP\.(get|post|put|delete)\b/],
      'M-BOUND': [SELECT_UNBOUNDED, /\.all(?![?!\w])/, /\bDir\.(glob|entries|children)\b|\bDir\[/, /\bFile\.readlines\b/],
    },
    writes: [/\bFile\.(write|delete|rename|unlink)\b/, /\bFileUtils\.(mv|rm|rm_f|rm_rf|cp)\b/, /\.(save|update|create|destroy|insert|delete)(!|\b)/, SQL_WRITE],
  },
  {
    id: 'php',
    exts: ['.php'],
    comment: { full: /^\s*(\/\/|#(?!\[)|\*|\/\*)/, trailing: /\s+(\/\/|#(?!\[)).*$/ },
    rules: {
      'M-IN': [/\$_(GET|POST|REQUEST|COOKIE|FILES|SERVER)\b/, /\$request->(input|get|query|post|all|json)\(/, /\$argv\b/, /\bRequest::(input|get|all)\(/, /php:\/\/input/],
      'M-SQL': [/(->|::)(query|exec|prepare|raw|whereRaw|selectRaw|orderByRaw|havingRaw|select|statement|unprepared)\(\s*"[^"]*\{?\$/,
        /(->|::|\b)(query|exec|prepare|raw|whereRaw|selectRaw|statement|unprepared|mysqli_query)\([^)]*(['"]\s*\.\s*\$|\$\w+\s*\.\s*['"])/],
      'M-CMD': [/(?<![\w>:$])(shell_exec|exec|system|passthru|popen|proc_open|pcntl_exec)\s*\(/, /(?<![\w])`[^`]+`/],
      'M-HTML': [/\{!!/, /<\?=\s*\$/, /\b(echo|print)\s+\$\w+/],
      'M-PATH': [/\b(file_get_contents|fopen|include|require|include_once|require_once|readfile|unlink|file_put_contents)\s*\(?[^;]*\$(_GET|_POST|_REQUEST|request|argv)/],
      'M-SECRET': [SECRET],
      'M-FAIL': [/\bjson_decode\(/, /\b(file_get_contents|fopen|file_put_contents|unlink|rename)\(/, /(?<![\w'"])@\w+\(/, /->(query|exec|execute)\(/],
      'M-REMOTE': [/\bcurl_(init|exec)\(/, /\bHttp::\w+\(/, /\bGuzzleHttp\b/, /\bfile_get_contents\(\s*['"]https?:/],
      'M-BOUND': [SELECT_UNBOUNDED, /->(fetchAll|get|all)\(\s*\)/, /::all\(\)/, /\bscandir\(/, /(?<![\w>:$])(glob|file)\(/],
    },
    writes: [/\b(file_put_contents|unlink|rename|copy)\(/, /->(save|delete|update|insert|create)\(/, SQL_WRITE],
  },
  {
    id: 'swift',
    exts: ['.swift'],
    comment: SLASH,
    rules: {
      'M-IN': [/\bCommandLine\.arguments\b/, /\breadLine\(/, /\breq(uest)?\.(content|query|parameters)\b/, /\bqueryItems\b/],
      'M-SQL': [/"\s*(SELECT|INSERT|UPDATE|DELETE)\b[^"]*\\\(/i, /\b(sqlite3_exec|sqlite3_prepare\w*|execute|prepare|query)\([^)]*"\s*\+/],
      'M-CMD': [/\bProcess\(\)/, /\bNSTask\b/, /\.(launchPath|executableURL)\b/, /\bsystem\(/, /\bposix_spawn\(/],
      'M-HTML': [/\.loadHTMLString\(/, /\bevaluateJavaScript\(/, /documentType:\s*\.html\b/],
      'M-PATH': [/\b(fileURLWithPath|contentsOfFile|atPath|contentsOf)\s*:[^)]*\b(req|request|arguments|query|input|parameters)\b/],
      'M-SECRET': [SECRET],
      'M-FAIL': [/\btry[!?]/, /\bJSONDecoder\(\)\.decode\(/, /\b(Data|String)\(contentsOf/, /\bFileManager\.default\.(moveItem|removeItem|copyItem|createDirectory)/,
        /\bcatch\s*\{\s*\}/, /\.write\((to|toFile):/],
      'M-REMOTE': [/\bURLSession\b/, /\bAF\.request\(|\bAlamofire\b/, /\bclient\.(get|post|put|delete)\(/],
      'M-BOUND': [SELECT_UNBOUNDED, /\bcontentsOfDirectory\(/, /\.all\(\)/, /\benumerator\(at/],
    },
    writes: [/\.write\((to|toFile):/, /\bFileManager\.default\.(moveItem|removeItem|copyItem|replaceItem)/, /\.(save|delete|create|update)\(on:/, SQL_WRITE],
  },
  {
    id: 'c',
    exts: ['.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.hh'],
    comment: SLASH,
    rules: {
      // the size half of M-IN: these copy input with no bound on its size
      'M-IN': [/\bargv\[/, /\b(getenv|scanf|fscanf|gets|fgets|recv|recvfrom|getline)\(/, /\bstd::cin\b/, /\b(strcpy|strcat|sprintf|vsprintf)\(/],
      'M-SQL': [/\b(sprintf|snprintf|sprintf_s)\([^;]*"\s*(SELECT|INSERT|UPDATE|DELETE)\b/i, /\b(sqlite3_exec|mysql_query|PQexec)\(/,
        /"\s*(SELECT|INSERT|UPDATE|DELETE)\b[^"]*"\s*\+/i],
      'M-CMD': [/\b(system|popen|_popen|_wsystem|execl|execlp|execle|execv|execvp|execve|posix_spawnp?)\(/, /\b(CreateProcess|ShellExecute)\w*\(/],
      'M-HTML': [/\bprintf\(\s*"[^"]*<\w+[^"]*%s/],
      'M-PATH': [/\b(fopen|open|unlink|remove|rename|access|stat|opendir)\([^)]*\b(argv|getenv|query|input|request|req)\b/],
      'M-SECRET': [SECRET],
      'M-FAIL': [/\b(malloc|calloc|realloc|fopen|fread|fwrite|strtol|strtoul|atoi|atol|atof|rename|remove|unlink)\(/],
      'M-REMOTE': [/\bcurl_easy_(perform|init)\(/, /\b(connect|getaddrinfo|gethostbyname)\(/],
      'M-BOUND': [SELECT_UNBOUNDED, /\breaddir\(/, /\bdirectory_iterator\b/],
    },
    writes: [/\b(fwrite|rename|unlink|remove)\(/, SQL_WRITE],
  },
  {
    id: 'shell',
    exts: ['.sh', '.bash', '.zsh'],
    comment: HASH,
    rules: {
      'M-IN': [/\$([1-9@*]|\{[1-9@*][^}]*\})/, /^\s*read\b/, /\bQUERY_STRING\b/],
      'M-SQL': [/\b(sqlite3|mysql|psql)\b.*\b(SELECT|INSERT|UPDATE|DELETE)\b[^"']*\$/i],
      'M-CMD': [/\beval\b/, /\b(ba|z)?sh\s+-c\b/, /^\s*\$\{?\w+\}?(\s|$)/],
      'M-HTML': [/\b(echo|printf)\s+["'][^"']*<\w+[^"']*\$/],
      'M-PATH': [/\b(rm|cat|cp|mv|source|chmod|chown)\s+(-\S+\s+)*[^|;&]*\$\{?([1-9@*]|QUERY_STRING)/],
      'M-SECRET': [SECRET, /(api[_-]?key|secret|password|passwd|token)\w*=[A-Za-z0-9_\-./+]{12,}\b/i],
      'M-FAIL': [/\|\|\s*true\b/, /2>\s*\/dev\/null/, /\bset\s+\+e\b/, /^\s*cd\s+[^&|;]+$/],
      'M-REMOTE': [/\b(curl|wget|ssh|scp)\b/],
      'M-BOUND': [SELECT_UNBOUNDED, /\bfind\b(?!.*-maxdepth)/],
    },
    writes: [/\b(mv|rm|cp)\s/, /\s>>?\s*(?!\/dev\/|&)["$\w./]/, SQL_WRITE],
  },
  // Any other source file: only what does not depend on the language (SQL in a string, secrets, well-known names of commands, sinks
  // and remote calls). It misses more than a profile of its own would; it is there so that no code file goes unasked.
  {
    id: 'generic',
    exts: [], // GENERIC_COMMENTS below
    comment: null, // by extension: commentOf
    rules: {
      'M-IN': [/\b(argv|ARGV|args)\s*\[/, /\b(request|req)\.(body|query|params|form|args|json|input|get)\b/, /\bparams\s*[.[]/,
        /\b(stdin|readline|read_line|readLine|gets)\b/, /\bSystem\.argv\b|\bcommandArgs\(|\bARGS\b/, /\$_(GET|POST|REQUEST)\b/],
      'M-SQL': [/\b(SELECT\b.*\bFROM|INSERT INTO|UPDATE \w+ SET|DELETE FROM)\b.*(\$\{|#\{|\\\(|\$[A-Za-z_]|%s|\{[A-Za-z_]\w*\})/i,
        /\b(SELECT\b.*\bFROM|INSERT INTO|UPDATE \w+ SET|DELETE FROM)\b.*["'`]\s*(\+\+?|\.\.?|<>|&)\s*[A-Za-z_$@(]/i,
        /\bEXEC(UTE)?\s*(\(|IMMEDIATE\b)?[^;]*(\|\||\+)\s*\w/i],
      'M-CMD': [/(?<![\w.:>])(system|popen|shell_exec|passthru|spawn|exec)\s*\(/,
        /\b(os\.execute|io\.popen|System\.cmd|os:cmd|Process\.(run|start|Start)|Invoke-Expression|Start-Process)\b/, /\bshell\s*=\s*(True|true)\b/, /\brun\(`/],
      'M-HTML': [/\bv-html\b/, /\{@html\b/, /\binnerHTML\s*=/, /\[innerHTML\]/, /\|\s*(safe|raw)\b/, /<%==|<%-|\{\{\{|\{!!/, /\bdangerouslySetInnerHTML\b/,
        /\.html_safe\b/, /\bset:html\b/],
      'M-PATH': [/\b(open|File\.(read|open|write)!?|readFile|io\.open|file_get_contents|fopen|readfile|send_file|sendFile)\s*\(?[^)]*\b(req|request|params|argv|ARGV|args|query|input)\b/],
      'M-SECRET': [SECRET],
      'M-FAIL': [/\bcatch\s*(\([^)]*\))?\s*\{\s*\}/, /\brescue\s+nil\b/, /\bpcall\(/, /\b(json|JSON|Json|Jason)\s*[.:]+\s*(parse|decode|loads?|read)!?\s*\(/,
        /\bjson_?decode\(/i, /\b(File|file|io|fs|os)\s*[.:]+\s*(read|write|open|delete|rename|remove|unlink)\w*!?\s*\(/,
        /\b(fopen|readFile|writeFile|file_get_contents|file_put_contents)\(/, /-ErrorAction\s+SilentlyContinue/],
      'M-REMOTE': [/\bfetch\(/, /\baxios\b/, /\b(HTTPoison|Req|Tesla|Finch)\.\w+/, /\bhttpc:request\b/, /\bInvoke-(WebRequest|RestMethod)\b/,
        /\bLWP::UserAgent\b/, /\bsocket\.http\b/, /\bhttp\.(get|post|put|delete|request)\(/, /\bHttpClient\b/, /\bdio\.(get|post)\(/i],
      'M-BOUND': [SELECT_UNBOUNDED, /\.(findAll|fetchAll|fetchall)\(\s*\)/, /\bRepo\.all\b/, /\b(readdir|readDir|listdir|list_dir|wildcard|Get-ChildItem)\b/,
        /\bFile\.ls!?\b/, /\bglob\(/],
    },
    writes: [SQL_WRITE, /\b(File|file|fs|io|os)\s*[.:]+\s*(write|rename|remove|delete|unlink|move)\w*!?\s*\(/, /\b(file_put_contents|writeFile|unlink|rename)\(/,
      /\bRepo\.(insert|update|delete)\w*!?\(/],
  },
];

// The extensions the generic profile reads, by how their comments start.
const GENERIC_COMMENTS = [
  [['//'], ['.dart', '.zig', '.sol', '.d', '.fs', '.fsx', '.m', '.mm', '.cu', '.ino', '.pas', '.move', '.cairo', '.gleam', '.odin', '.hx', '.vala']],
  [['#'], ['.ex', '.exs', '.r', '.jl', '.pl', '.pm', '.nim', '.ps1', '.psm1', '.cr', '.tcl', '.gd', '.nix', '.vy', '.coffee', '.raku', '.awk', '.fish']],
  [['--'], ['.lua', '.hs', '.elm', '.sql', '.adb', '.ads', '.purs']],
  [['%'], ['.erl', '.hrl']],
  [[';'], ['.clj', '.cljs', '.cljc', '.lisp', '.el', '.scm', '.rkt']],
  [["'"], ['.vb', '.bas', '.vbs']],
  [['(*'], ['.ml', '.mli', '.sml']],
  [['<!--', '//'], ['.vue', '.svelte', '.astro', '.html', '.htm']],
  [['<!--', '<%#', '//'], ['.erb', '.ejs']],
  [['<!--', '{{!'], ['.hbs', '.handlebars', '.mustache']],
  [['<!--', '{#'], ['.twig', '.jinja', '.j2', '.njk']],
  [['#', '//'], ['.tf', '.hcl']],
];
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const GENERIC_BY_EXT = new Map();
for (const [marks, exts] of GENERIC_COMMENTS) {
  const alts = marks.map((m) => (m === '#' ? '#(?!\\{)' : escape(m))).join('|');
  const block = marks.includes('//') ? '|\\*|\\/\\*' : '';
  const comment = { full: new RegExp(`^\\s*(${alts}${block})`), trailing: new RegExp(`\\s+(${alts}).*$`) };
  for (const ext of exts) GENERIC_BY_EXT.set(ext, comment);
}
const BY_ID = new Map(PROFILES.map((p) => [p.id, p]));
/** The profiles in the order reports list them, and the ones a reviewer was measured on (the spike, docs/maturity.md). */
export const PROFILE_IDS = PROFILES.map((p) => p.id);
export const MEASURED = ['js', 'py'];
const ATOMIC_WINDOW = 30; // two writes this close are treated as one multi-step write

const extOf = (file) => {
  const name = file.slice(file.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
};

/** The id of the profile that reads a file ('generic' for a source file with no profile of its own), or null for a file that is not code. */
export function languageOf(file) {
  const ext = extOf(file);
  return PROFILES.find((p) => p.exts.includes(ext))?.id ?? (GENERIC_BY_EXT.has(ext) ? 'generic' : null);
}

const commentOf = (lang, file) => (lang === 'generic' ? GENERIC_BY_EXT.get(extOf(file ?? '')) : BY_ID.get(lang)?.comment) ?? SLASH;

/** The code part of a line: a trailing comment is a claim, not code. The generic profile needs the file, for its comments. */
export function codeOf(line, lang, file) {
  const comment = commentOf(lang, file);
  return comment.full.test(line) ? '' : line.replace(comment.trailing, '').trim();
}

/**
 * The candidates in one file: `{ criterion, line, hash, code }`. The hash is of the criterion and the code of the line (comments left
 * out), and of how many times that same code came before in the file, so it survives the line moving and a comment changing, and two
 * identical lines are two candidates.
 */
export function detect(text, file) {
  const lang = languageOf(file);
  if (!lang) return { supported: false, candidates: [] };
  const profile = BY_ID.get(lang);
  const lines = text.split('\n').map((l) => codeOf(l, lang, file));
  const candidates = [];
  const seen = new Map();
  const add = (criterion, i) => {
    if (candidates.some((c) => c.criterion === criterion && c.line === i + 1)) return;
    const norm = lines[i].replace(/\s+/g, ' ');
    const key = `${criterion}\0${norm}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const hash = createHash('sha1').update(`${key}\0${n}`).digest('hex').slice(0, 6);
    candidates.push({ criterion, line: i + 1, hash, code: lines[i] });
  };
  lines.forEach((code, i) => {
    if (!code) return;
    for (const [criterion, patterns] of Object.entries(profile.rules)) if (patterns.some((re) => re.test(code))) add(criterion, i);
  });
  const writes = lines.map((code, i) => (code && profile.writes.some((re) => re.test(code)) ? i : -1)).filter((i) => i >= 0);
  let covered = -Infinity;
  for (let k = 0; k + 1 < writes.length; k++) {
    if (writes[k] <= covered || writes[k + 1] - writes[k] > ATOMIC_WINDOW) continue;
    add('M-ATOMIC', writes[k]);
    covered = writes[k] + ATOMIC_WINDOW;
  }
  candidates.sort((a, b) => a.line - b.line || a.criterion.localeCompare(b.criterion));
  return { supported: true, candidates };
}
