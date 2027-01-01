# Hultgren local-only, disposable PostgreSQL fixture; never connect to cloud.
$ErrorActionPreference='Stop'
$container='vimelo-weekly-leads-fixture-0101'
if(docker ps -a --filter "name=^/$container$" --format '{{.Names}}'){throw 'Fixture already exists; inspect first'}
function Check {if($LASTEXITCODE -ne 0){throw "fixture step failed with exit $LASTEXITCODE"}}
docker run --pull never --network none --name $container --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=synthetic-fixture-only -d postgres:17;Check
try{
 for($i=0;$i -lt 30;$i++){docker exec $container pg_isready -U postgres *> $null;if($LASTEXITCODE -eq 0){break};Start-Sleep -Seconds 1};Check
 foreach($name in 'fixture','schema-proposal','regression','progress-regression'){
  docker cp "docs/sql/vimelo-weekly-leads/$name.sql" "${container}:/$name.sql";Check
  docker exec $container psql -U postgres -q -v ON_ERROR_STOP=1 -f "/$name.sql";Check
 }
 python docs/sql/vimelo-weekly-leads/concurrency.py;Check
}finally{docker rm -f $container}
