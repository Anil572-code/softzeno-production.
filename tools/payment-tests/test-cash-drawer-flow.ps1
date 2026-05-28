$ErrorActionPreference = "Stop"
$BaseUrl = "http://localhost:5000"
$Email = "admin@cassi.com"
$Password = "Cassi@12345"
Write-Host "Logging in..."
$login = Invoke-RestMethod `
  -Uri "$BaseUrl/auth/login" `
  -Method POST `
  -ContentType "application/json" `
  -Body (@{
    email = $Email
    password = $Password
  } | ConvertTo-Json)
$token = $login.accessToken
$headers = @{
  Authorization = "Bearer $token"
}
Write-Host "Loading current cash session..."
$current = Invoke-RestMethod `
  -Uri "$BaseUrl/billing/cash-sessions/current" `
  -Method GET `
  -Headers $headers
if (-not $current.session) {
  Write-Host "No open drawer. Opening drawer..."
  Invoke-RestMethod `
    -Uri "$BaseUrl/billing/cash-sessions/open" `
    -Method POST `
    -Headers $headers `
    -ContentType "application/json" `
    -Body (@{
      openingCash = 5000
    } | ConvertTo-Json) | Out-Null
}
Write-Host "Creating test Cash Out movement..."
$movementResponse = Invoke-RestMethod `
  -Uri "$BaseUrl/billing/cash-sessions/movements" `
  -Method POST `
  -Headers $headers `
  -ContentType "application/json" `
  -Body (@{
    direction = "Cash Out"
    amount = 100
    reason = "Market Purchase"
    counterpartyName = "Test Staff"
    referenceNumber = "TEST-VOID-001"
    note = "Automated test movement"
  } | ConvertTo-Json)
$movementId = $movementResponse.movement.id
Write-Host "Created movement:" $movementId
Write-Host "Voiding test movement..."
Invoke-RestMethod `
  -Uri "$BaseUrl/billing/cash-sessions/movements/$movementId/void" `
  -Method PATCH `
  -Headers $headers `
  -ContentType "application/json" `
  -Body (@{
    reason = "Automated test wrong entry"
  } | ConvertTo-Json) | Out-Null
Write-Host "Reloading current cash session..."
$final = Invoke-RestMethod `
  -Uri "$BaseUrl/billing/cash-sessions/current" `
  -Method GET `
  -Headers $headers
Write-Host ""
Write-Host "Cash Drawer Test Completed"
Write-Host "Session:" $final.session.sessionNumber
Write-Host "Cash In:" $final.session.cashIn
Write-Host "Cash Out:" $final.session.cashOut
Write-Host "Expected Cash:" $final.session.expectedCash
Write-Host "Movement Count:" $final.movements.Count
