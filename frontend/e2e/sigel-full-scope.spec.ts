import { expect, test, type Page } from '@playwright/test'

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@eventpro.com.br'
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Teste123!'

function makeValidCpf(seed: number): string {
  const digits = String(seed % 1_000_000_000).padStart(9, '1').split('').map(Number)
  if (digits.every(d => d === digits[0])) digits[8] = (digits[8] + 1) % 10
  const calc = (base: number[]) => {
    const sum = base.reduce((acc, digit, idx) => acc + digit * (base.length + 1 - idx), 0)
    const mod = (sum * 10) % 11
    return mod === 10 ? 0 : mod
  }
  digits.push(calc(digits))
  digits.push(calc(digits))
  return digits.join('')
}

function makeValidCnpj(seed: number): string {
  const base8 = String(seed % 100_000_000).padStart(8, '2')
  const digits = `${base8}0001`.split('').map(Number)
  const calc = (nums: number[], weights: number[]) => {
    const sum = nums.reduce((acc, digit, idx) => acc + digit * weights[idx], 0)
    const mod = sum % 11
    return mod < 2 ? 0 : 11 - mod
  }
  digits.push(calc(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]))
  digits.push(calc(digits, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]))
  return digits.join('')
}

async function login(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Senha').fill(password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page).toHaveURL(/\/dashboard/)
}

async function selectSearchable(page: Page, label: string, searchText: string, optionText: string) {
  const searchInput = page.getByRole('textbox', { name: `Buscar ${label.toLowerCase()}`, exact: true })
  await searchInput.fill(searchText)
  const select = page.getByRole('combobox', { name: label, exact: true })
  await expect(select.locator('option', { hasText: optionText }).first()).toBeAttached()
  const value = await select.locator('option', { hasText: optionText }).first().getAttribute('value')
  if (!value) throw new Error(`Option "${optionText}" not found for "${label}"`)
  await select.selectOption(value)
}

test.describe.serial('SIGEL — Fluxo End-to-End Completo conforme ESCOPO.md', () => {
  const runId = Date.now()
  const shortId = String(runId).slice(-6)
  const employeeRegistration = `E2E-${shortId}`
  const employeeName = `Colaborador E2E ${shortId}`
  const employeeUpdatedName = `Colaborador E2E Atualizado ${shortId}`
  const operatorEmail = `operador.e2e.${shortId}@eventpro.test`
  const operatorPassword = `Sigel@${shortId}!`
  const restrictedRoleName = `Leitor RH E2E ${shortId}`
  const restrictedEmail = `leitor.e2e.${shortId}@eventpro.test`

  const customerPfName = `Cliente PF E2E ${shortId}`
  const customerPfCpf = makeValidCpf(runId)
  const customerPjName = `Buffet PJ E2E ${shortId}`
  const customerPjUpdatedName = `Buffet PJ E2E Eventos ${shortId}`
  const customerPjCnpj = makeValidCnpj(runId + 11)

  const supplierName = `Fornecedor Audio E2E ${shortId}`
  const supplierUpdatedName = `Fornecedor Audio Pro E2E ${shortId}`
  const supplierCnpj = makeValidCnpj(runId + 29)

  const categoryName = `Som Profissional E2E ${shortId}`
  const categoryUpdatedName = `Som e Áudio E2E ${shortId}`
  const equipmentCode = `E2E-${shortId}`
  const equipmentName = `Caixa Ativa E2E ${shortId}`
  const equipmentUpdatedName = `Caixa Ativa 1000W E2E ${shortId}`
  const promoName = `Pacote Temporada E2E ${shortId}`
  const promoUpdatedName = `Pacote Festas E2E ${shortId}`

  test('RF_B1, RF_B2, RF_B3, RF_S1 + RBAC: Login, cadastro/edição de funcionário, perfil e usuário operacional', async ({ page }) => {
    // RF_B1: rejeita credenciais inválidas
    await page.goto('/login')
    await page.getByLabel('E-mail').fill(ADMIN_EMAIL)
    await page.getByLabel('Senha').fill('senha-errada')
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByText(/inválid|credenciais|incorret/i)).toBeVisible()

    // RF_B1: login válido como administrador
    await login(page, ADMIN_EMAIL, ADMIN_PASSWORD)
    await expect(page.getByRole('navigation')).toBeVisible()

    // RF_B2 e RF_S1: cadastrar e consultar funcionário
    await page.getByRole('link', { name: 'Funcionários' }).click()
    await expect(page).toHaveURL(/\/dashboard\/employees/)
    await page.getByRole('button', { name: 'Novo funcionário' }).click()
    await page.getByLabel('Matrícula').fill(employeeRegistration)
    await page.getByLabel('Nome').fill(employeeName)
    await page.getByLabel('Setor').selectOption('administrative')
    await page.getByLabel('Data de admissão').fill('2025-01-15')
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: employeeName })).toBeVisible()

    // RF_B3: atualizar funcionário
    const employeeRow = page.locator('tr', { hasText: employeeName })
    await employeeRow.getByRole('button', { name: 'Editar' }).click()
    await page.getByLabel('Nome').fill(employeeUpdatedName)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: employeeUpdatedName })).toBeVisible()

    // Criar perfil restrito (somente ReadEmployees) para validar RBAC
    await page.getByRole('link', { name: 'Perfis' }).click()
    await expect(page).toHaveURL(/\/dashboard\/roles/)
    await page.getByRole('button', { name: 'Novo perfil' }).click()
    await page.getByLabel('Nome').fill(restrictedRoleName)
    await page.getByLabel('Consultar funcionários').check()
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: restrictedRoleName })).toBeVisible()

    // Criar usuário operacional (Administrador + vinculado ao funcionário ativo)
    await page.getByRole('link', { name: 'Usuários' }).click()
    await expect(page).toHaveURL(/\/dashboard\/users/)
    await page.getByRole('button', { name: 'Novo usuário' }).click()
    await page.getByLabel('E-mail').fill(operatorEmail)
    await page.getByLabel('Senha', { exact: true }).fill(operatorPassword)
    await selectSearchable(page, 'Perfil', 'Admin', 'Administrador')
    await selectSearchable(page, 'Funcionário (opcional)', employeeUpdatedName.slice(0, 12), employeeUpdatedName)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: operatorEmail })).toBeVisible()

    // Criar usuário restrito (sem permissões operacionais)
    await page.getByRole('button', { name: 'Novo usuário' }).click()
    await page.getByLabel('E-mail').fill(restrictedEmail)
    await page.getByLabel('Senha', { exact: true }).fill(operatorPassword)
    await selectSearchable(page, 'Perfil', restrictedRoleName.slice(0, 10), restrictedRoleName)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: restrictedEmail })).toBeVisible()
  })

  test('Controle de acesso por perfil (RBAC): usuário restrito acessa apenas rotas permitidas', async ({ page }) => {
    await login(page, restrictedEmail, operatorPassword)
    await expect(page.getByRole('link', { name: 'Funcionários' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Locações' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Operações e relatórios' })).toHaveCount(0)

    // Tentativa de acesso direto a rota não autorizada deve redirecionar para /dashboard
    await page.goto('/dashboard/rentals')
    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('RF_B4..B14 e RF_S2..S6: Cadastros e atualizações de clientes (PF/PJ), fornecedores, categorias, equipamentos e pacotes', async ({ page }) => {
    await login(page, operatorEmail, operatorPassword)

    // RF_B4, RF_B5, RF_B6, RF_S2: Clientes PF e PJ
    await page.getByRole('link', { name: 'Clientes' }).click()
    await expect(page).toHaveURL(/\/dashboard\/customers/)

    // Cliente PF
    await page.getByRole('button', { name: 'Novo cliente' }).click()
    await page.getByLabel('Pessoa física (CPF)').check()
    await page.getByLabel('Nome completo').fill(customerPfName)
    await page.getByLabel('CPF', { exact: true }).fill(customerPfCpf)
    await page.getByLabel('E-mail (opcional)').fill(`pf.${shortId}@cliente.test`)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: customerPfName })).toBeVisible()

    // Cliente PJ
    await page.getByRole('button', { name: 'Novo cliente' }).click()
    await page.getByLabel('Pessoa jurídica (CNPJ)').check()
    await page.getByLabel('Razão social / Nome').fill(customerPjName)
    await page.getByLabel('CNPJ', { exact: true }).fill(customerPjCnpj)
    await page.getByLabel('E-mail (opcional)').fill(`pj.${shortId}@cliente.test`)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: customerPjName })).toBeVisible()

    // Editar cliente PJ
    await page.locator('tr', { hasText: customerPjName }).getByRole('button', { name: 'Editar' }).click()
    await page.getByLabel('Razão social / Nome').fill(customerPjUpdatedName)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: customerPjUpdatedName })).toBeVisible()

    // RF_B7, RF_B8, RF_S3: Fornecedores
    await page.getByRole('link', { name: 'Fornecedores' }).click()
    await expect(page).toHaveURL(/\/dashboard\/suppliers/)
    await page.getByRole('button', { name: 'Novo fornecedor' }).click()
    await page.getByLabel('Razão social / Nome').fill(supplierName)
    await page.getByLabel('CNPJ', { exact: true }).fill(supplierCnpj)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: supplierName })).toBeVisible()

    await page.locator('tr', { hasText: supplierName }).getByRole('button', { name: 'Editar' }).click()
    await page.getByLabel('Razão social / Nome').fill(supplierUpdatedName)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: supplierUpdatedName })).toBeVisible()

    // RF_B9, RF_B10, RF_S4: Categorias
    await page.getByRole('link', { name: 'Categorias' }).click()
    await expect(page).toHaveURL(/\/dashboard\/categories/)
    await page.getByRole('button', { name: /Nova categoria|Novo/i }).click()
    await page.getByLabel('Nome').fill(categoryName)
    await page.getByLabel('Descrição').fill('Armazenar em local seco e ventilado')
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: categoryName })).toBeVisible()

    await page.locator('tr', { hasText: categoryName }).getByRole('button', { name: 'Editar' }).click()
    await page.getByLabel('Nome').fill(categoryUpdatedName)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: categoryUpdatedName })).toBeVisible()

    // RF_B11, RF_B12, RF_S5: Equipamentos
    await page.getByRole('link', { name: 'Equipamentos' }).click()
    await expect(page).toHaveURL(/\/dashboard\/equipments/)
    await page.getByRole('button', { name: /Novo equipamento|Novo/i }).click()
    await page.getByLabel('Código do modelo').fill(equipmentCode)
    await page.getByLabel('Nome').fill(equipmentName)
    await page.getByLabel('Categoria').selectOption({ label: categoryUpdatedName })
    await page.getByLabel('Valor da diária (R$)').fill('150,00')
    await page.getByLabel('Armazenamento e manuseio').fill('Usar capa protetora no transporte')
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: equipmentName })).toBeVisible()

    await page.locator('tr', { hasText: equipmentName }).getByRole('button', { name: 'Editar' }).click()
    await page.getByLabel('Nome').fill(equipmentUpdatedName)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: equipmentUpdatedName })).toBeVisible()

    // RF_B13, RF_B14, RF_S6: Pacotes promocionais sazonais
    await page.getByRole('link', { name: 'Pacotes promocionais' }).click()
    await expect(page).toHaveURL(/\/dashboard\/promotions/)
    await page.getByRole('button', { name: /Novo pacote|Novo/i }).click()
    await page.getByLabel('Nome').fill(promoName)
    await page.getByLabel('Início').fill('2026-01-01')
    await page.getByLabel('Fim').fill('2026-12-31')
    await page.getByLabel('Desconto (%)').fill('10')
    await page.getByLabel('Meta de locações').fill('5')
    await page.getByRole('checkbox', { name: equipmentUpdatedName, exact: true }).check()
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: promoName })).toBeVisible()

    await page.locator('tr', { hasText: promoName }).getByRole('button', { name: 'Editar' }).click()
    await page.getByLabel('Nome').fill(promoUpdatedName)
    await page.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByRole('cell', { name: promoUpdatedName })).toBeVisible()
  })

  test('RF_F5, RF_F6, RF_S9, RF_F1, RF_F9, RF_F10: Solicitação de aquisição, aprovação e entrada por compra parcelada', async ({ page }) => {
    await login(page, operatorEmail, operatorPassword)
    await page.getByRole('link', { name: 'Operações e relatórios' }).click()
    await expect(page).toHaveURL(/\/dashboard\/operations/)

    // RF_F5: Registrar solicitação de aquisição
    const reqEquipSelect = page.getByLabel('Equipamento').first()
    await expect(reqEquipSelect.locator('option', { hasText: equipmentUpdatedName })).toBeAttached()
    const equipId = await reqEquipSelect.locator('option', { hasText: equipmentUpdatedName }).getAttribute('value')
    if (!equipId) throw new Error('Equipamento não encontrado na lista de solicitação')

    await reqEquipSelect.selectOption(equipId)
    await page.getByLabel('Quantidade').first().fill('3')
    await page.getByRole('button', { name: 'Adicionar equipamento' }).click()
    await page.getByLabel('Justificativa (opcional)').fill(`Demanda de eventos E2E ${shortId}`)
    await page.getByRole('button', { name: 'Enviar solicitação' }).click()
    await expect(page.getByRole('status')).toContainText('Solicitação registrada como pendente.')

    // RF_F6 e RF_S9: Consultar e aprovar solicitação
    const requestCard = page.locator('div.divide-y > div', { hasText: `Demanda de eventos E2E ${shortId}` }).first()
    await requestCard.getByRole('button', { name: 'Aprovar' }).click()
    await expect(page.getByRole('status')).toContainText('Solicitação aprovada.')

    // RF_F1, RF_F9, RF_F10: Registrar entrada por compra parcelada vinculada à solicitação aprovada
    await page.getByRole('button', { name: 'Entradas de estoque' }).click()
    await page.getByLabel('Equipamento').first().selectOption(equipId)
    await page.getByLabel('Tipo de movimentação').selectOption('compra')
    await page.getByLabel('Quantidade').fill('3')
    await selectSearchable(page, 'Fornecedor', supplierUpdatedName.slice(0, 12), supplierUpdatedName)
    await page.getByLabel('Observação / referência').fill(`NF Compra E2E ${shortId}`)

    // Vincular solicitação aprovada
    const allocationCheckbox = page.locator('fieldset', { hasText: 'Solicitações aprovadas e garantia' })
      .locator('input[type="checkbox"]').first()
    await expect(allocationCheckbox).toBeVisible()
    await allocationCheckbox.check()

    await page.getByLabel('Garantia válida até (opcional)').fill('2027-12-31')
    await page.getByLabel('Forma de pagamento').selectOption('parcelado')

    const dueDates = page.getByLabel('Vencimento')
    const amounts = page.getByLabel('Valor da parcela')
    await dueDates.nth(0).fill('2026-12-15')
    await amounts.nth(0).fill('1000,00')
    await page.getByRole('button', { name: 'Adicionar parcela' }).click()
    await dueDates.nth(1).fill('2027-01-15')
    await amounts.nth(1).fill('1000,00')

    await page.getByRole('button', { name: 'Registrar entrada' }).click()
    await expect(page.getByRole('status')).toContainText('Entrada de estoque registrada.')
    await expect(page.getByRole('cell', { name: `NF Compra E2E ${shortId}` })).toBeVisible()
  })

  test('RF_F3, RF_F4, RF_F2, RF_F9, RF_F10, RF_F11, RF_S7, RF_S8: Locação com pacote promocional, devolução/vistoria com avaria e ciclo de manutenção', async ({ page }) => {
    await login(page, operatorEmail, operatorPassword)

    // RF_F3, RF_F11, RF_S7, RF_S8: Locação parcelada para cliente PJ com pacote promocional (10% desconto)
    await page.getByRole('link', { name: 'Locações' }).click()
    await expect(page).toHaveURL(/\/dashboard\/rentals/)

    const customerSelect = page.getByLabel('Cliente')
    await expect(customerSelect.locator('option', { hasText: customerPjUpdatedName })).toBeAttached()
    const customerOptionVal = await customerSelect.locator('option', { hasText: customerPjUpdatedName }).getAttribute('value')
    await customerSelect.selectOption(customerOptionVal!)

    // 2 diárias (2026-12-10 a 2026-12-12) * 2 unidades * R$ 150,00 = R$ 600,00 - 10% = R$ 540,00
    await page.getByLabel('Data de retirada').fill('2026-12-10')
    await page.getByLabel('Devolução prevista').fill('2026-12-12')

    const equipSelect = page.getByLabel('Equipamento disponível')
    await expect(equipSelect.locator('option', { hasText: equipmentUpdatedName })).toBeAttached()
    const equipOptionVal = await equipSelect.locator('option', { hasText: equipmentUpdatedName }).getAttribute('value')
    await equipSelect.selectOption(equipOptionVal!)
    await page.getByLabel('Quantidade').fill('2')
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click()

    const promoSelect = page.getByLabel('Pacote promocional')
    const promoOptionVal = await promoSelect.locator('option', { hasText: promoUpdatedName }).getAttribute('value')
    await promoSelect.selectOption(promoOptionVal!)

    // Parcelamento em 2x de R$ 270,00
    await page.getByRole('button', { name: 'Adicionar parcela' }).click()
    await page.getByRole('button', { name: 'Adicionar parcela' }).click()
    const installmentDueDates = page.locator('label', { hasText: /Parcela \d+ · vencimento/ }).locator('input')
    const installmentAmounts = page.getByLabel('Valor (R$)')
    await installmentDueDates.nth(0).fill('2026-12-20')
    await installmentAmounts.nth(0).fill('270,00')
    await installmentDueDates.nth(1).fill('2027-01-20')
    await installmentAmounts.nth(1).fill('270,00')

    await page.getByRole('button', { name: /Visualizar resumo|Pré-visualizar|Conferir resumo/i }).click()
    await expect(page.getByText(/540,00/)).toBeVisible()
    await page.getByRole('button', { name: /Confirmar locação/i }).click()
    await expect(page.getByRole('status')).toContainText('Locação registrada com sucesso.')
    await expect(page.getByRole('cell', { name: customerPjUpdatedName }).first()).toBeVisible()

    // RF_F4, RF_F9: Devolução e vistoria (1 íntegra + 1 danificada -> manutenção)
    await page.getByRole('link', { name: 'Devolução e vistoria' }).click()
    await expect(page).toHaveURL(/\/dashboard\/returns/)
    await page.getByPlaceholder('Buscar por nome ou CPF/CNPJ').fill(customerPjUpdatedName)
    await page.getByRole('button', { name: 'Vistoriar devolução' }).first().click()

    await page.getByLabel('Data real da devolução').fill('2026-12-12')
    const unitSelects = page.locator('select')
    await expect(unitSelects).toHaveCount(2)
    await unitSelects.nth(0).selectOption('bom')
    await unitSelects.nth(1).selectOption('danificado')

    await page.getByRole('button', { name: 'Visualizar resumo' }).click()
    await expect(page.getByRole('heading', { name: /Resumo da devolução/ })).toBeVisible()
    await expect(page.locator('span', { hasText: 'Danificada · manutenção' })).toBeVisible()
    await page.getByRole('button', { name: 'Confirmar recebimento' }).click()
    await expect(page.getByRole('status')).toContainText('Devolução registrada e vistoria concluída com sucesso.')

    // RF_F2, RF_F9: Envio e retorno de manutenção externa
    await page.getByRole('link', { name: 'Operações e relatórios' }).click()
    await page.getByRole('button', { name: 'Entradas de estoque' }).click()

    const entryEquipSelect = page.getByLabel('Equipamento').first()
    await expect(entryEquipSelect.locator('option', { hasText: equipmentUpdatedName })).toBeAttached()
    const entryEquipVal = await entryEquipSelect.locator('option', { hasText: equipmentUpdatedName }).getAttribute('value')
    await entryEquipSelect.selectOption(entryEquipVal!)
    await page.getByLabel('Tipo de movimentação').selectOption('envio_manutencao')
    await page.getByLabel('Quantidade').fill('1')
    await page.getByLabel('Observação / referência').fill(`Envio manutenção E2E ${shortId}`)
    await page.getByRole('button', { name: 'Registrar entrada' }).click()
    await expect(page.getByRole('status')).toContainText('Entrada de estoque registrada.')

    // Retorno da manutenção
    await entryEquipSelect.selectOption(entryEquipVal!)
    await page.getByLabel('Tipo de movimentação').selectOption('retorno_manutencao')
    await page.getByLabel('Quantidade').fill('1')
    await selectSearchable(page, 'Fornecedor do serviço', supplierUpdatedName.slice(0, 12), supplierUpdatedName)
    await page.getByLabel('Condição no retorno').selectOption('bom')
    await page.getByLabel('Observação / referência').fill(`Retorno manutenção E2E ${shortId}`)
    await page.getByRole('button', { name: 'Registrar entrada' }).click()
    await expect(page.getByRole('status')).toContainText('Entrada de estoque registrada.')
  })

  test('RF_F7, RF_F8, RF_S10, RF_S11, RF_S12, RF_S13: Quitação financeira (a receber e a pagar) e relatórios gerenciais', async ({ page }) => {
    await login(page, operatorEmail, operatorPassword)
    await page.getByRole('link', { name: 'Operações e relatórios' }).click()

    // RF_S10, RF_F7: Quitar 1 conta a receber da locação
    await page.getByRole('button', { name: 'Contas a pagar e receber' }).click()
    await page.getByLabel('Tipo de título').selectOption('receber')
    await page.getByLabel('Situação financeira').selectOption('aberto')
    const recRow = page.locator('tr', { hasText: customerPjUpdatedName }).first()
    await expect(recRow).toBeVisible()
    await recRow.getByRole('button', { name: 'Registrar recebimento' }).click()
    await expect(page.getByRole('status')).toContainText('Recebimento registrado com sucesso.')

    // RF_S10, RF_F8: Quitar 1 conta a pagar da compra
    await page.getByLabel('Tipo de título').selectOption('pagar')
    await page.getByLabel('Situação financeira').selectOption('aberto')
    const payRow = page.locator('tr', { hasText: supplierUpdatedName }).first()
    await expect(payRow).toBeVisible()
    await payRow.getByRole('button', { name: 'Registrar pagamento' }).click()
    await expect(page.getByRole('status')).toContainText('Pagamento registrado com sucesso.')

    // RF_S11, RF_S12, RF_S13 + Histórico do equipamento: Relatórios
    await page.getByRole('button', { name: 'Relatórios' }).click()

    // RF_S12: Posição de estoque
    await page.getByLabel('Relatório').selectOption('stock-position')
    await expect(page.getByRole('cell', { name: categoryUpdatedName }).first()).toBeVisible()

    // RF_S11: Fluxo financeiro mensal
    await page.getByLabel('Relatório').selectOption('financial-monthly')
    await expect(page.locator('table tbody tr').first()).toBeVisible()

    // RF_S13: Desempenho de pacotes promocionais (verifica progresso da meta = 1/5 = 20%)
    await page.getByLabel('Relatório').selectOption('promotions-performance')
    const promoReportRow = page.locator('tr', { hasText: promoUpdatedName })
    await expect(promoReportRow).toBeVisible()
    await expect(promoReportRow).toContainText('20')

    // Histórico do equipamento (compra, locação, envio e retorno de manutenção)
    await page.getByLabel('Relatório').selectOption('equipment-history')
    const historyEquipSelect = page.locator('label', { hasText: /^Equipamento/ }).locator('select')
    await expect(historyEquipSelect.locator('option', { hasText: equipmentUpdatedName })).toBeAttached()
    const historyEquipVal = await historyEquipSelect.locator('option', { hasText: equipmentUpdatedName }).getAttribute('value')
    await historyEquipSelect.selectOption(historyEquipVal!)
    await expect(page.getByRole('cell', { name: 'Compra' }).first()).toBeVisible()
    await expect(page.getByRole('cell', { name: 'Locação' }).first()).toBeVisible()
    await expect(page.getByRole('cell', { name: 'Envio para manutenção' }).first()).toBeVisible()
    await expect(page.getByRole('cell', { name: 'Retorno da manutenção' }).first()).toBeVisible()
  })
})
